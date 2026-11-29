import { NextResponse } from "next/server";
import {
  SUPABASE_ENV,
  VAPID_ENV,
  createAdminClient,
  hasBearerSecret,
  notConfigured,
  readEnv,
  sendToSubscriptions,
  summaryPayload,
  unauthorized,
  vapidProblem,
  type DueRow,
  type SubscriptionRow,
} from "@/lib/push/server";

// Called every 5 minutes by pg_cron (supabase/scripts/schedule_push_cron.sql).
// Sends the morning / evening summaries that notification_due says are due.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A summary is about one day: no use delivering it hours later.
const SUMMARY_TTL_SECONDS = 3 * 60 * 60;

export async function POST(request: Request) {
  const secret = readEnv(["CRON_SECRET"] as const);
  if (!secret.ok) return notConfigured(secret.missing);
  if (!hasBearerSecret(request, secret.env.CRON_SECRET)) return unauthorized();

  // Preview and production share one database: only production sends,
  // so the same summary is never sent twice.
  if (process.env.VERCEL_ENV !== "production") {
    return NextResponse.json({ ok: true, skipped: true });
  }

  const config = readEnv([...SUPABASE_ENV, ...VAPID_ENV]);
  if (!config.ok) return notConfigured(config.missing);
  const env = config.env;
  const vapid = {
    subject: env.VAPID_SUBJECT,
    publicKey: env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
  };
  const problem = vapidProblem(vapid);
  if (problem) {
    console.error(`[push] run: ${problem}`);
    return NextResponse.json({ ok: false, error: "vapid_invalid" }, { status: 500 });
  }

  const admin = createAdminClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

  const { data: dueData, error: dueError } = await admin.rpc("notification_due", { p_now: new Date().toISOString() });
  if (dueError) {
    console.error("[push] run: notification_due failed");
    return NextResponse.json({ ok: false, error: "due_failed" }, { status: 500 });
  }
  const due = (dueData ?? []) as DueRow[];
  const totals = { ok: true, due: due.length, sent: 0, failed: 0, removed: 0 };
  if (due.length === 0) return NextResponse.json(totals);

  const userIds = [...new Set(due.map((row) => row.user_id))];
  const { data: subData, error: subError } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .in("user_id", userIds);
  if (subError) {
    console.error("[push] run: reading subscriptions failed");
    return NextResponse.json({ ok: false, error: "subscriptions_failed" }, { status: 500 });
  }
  const byUser = new Map<string, SubscriptionRow[]>();
  for (const sub of (subData ?? []) as SubscriptionRow[]) {
    const list = byUser.get(sub.user_id) ?? [];
    list.push(sub);
    byUser.set(sub.user_id, list);
  }

  for (const row of due) {
    const subs = byUser.get(row.user_id) ?? [];
    if (subs.length === 0) continue;
    const counts = await sendToSubscriptions(admin, vapid, subs, summaryPayload(row), SUMMARY_TTL_SECONDS);
    totals.sent += counts.sent;
    totals.failed += counts.failed;
    totals.removed += counts.removed;
    // Recorded once at least one device got it. All failed: not recorded,
    // so the next run (within the 30-minute window) tries again.
    if (counts.sent > 0) {
      const { error } = await admin.rpc("notification_mark_sent", {
        p_user_id: row.user_id,
        p_kind: row.kind,
        p_target_date: row.target_date,
      });
      if (error) console.error("[push] run: notification_mark_sent failed");
    }
  }

  console.log(`[push] run: due ${totals.due}, sent ${totals.sent}, failed ${totals.failed}, removed ${totals.removed}`);
  return NextResponse.json(totals);
}
