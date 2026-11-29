import { NextResponse } from "next/server";
import {
  SUPABASE_ENV,
  TEST_PAYLOAD,
  VAPID_ENV,
  createAdminClient,
  notConfigured,
  readEnv,
  sendToSubscriptions,
  unauthorized,
  userIdFromRequest,
  vapidProblem,
  type SubscriptionRow,
} from "@/lib/push/server";

// Sends a test notification to all of my registered browsers.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEST_TTL_SECONDS = 10 * 60;

export async function POST(request: Request) {
  const config = readEnv([...SUPABASE_ENV, ...VAPID_ENV]);
  if (!config.ok) return notConfigured(config.missing);
  const env = config.env;
  const admin = createAdminClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

  const userId = await userIdFromRequest(admin, request);
  if (!userId) return unauthorized();

  const vapid = {
    subject: env.VAPID_SUBJECT,
    publicKey: env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
  };
  const problem = vapidProblem(vapid);
  if (problem) {
    console.error(`[push] test: ${problem}`);
    return NextResponse.json({ ok: false, error: "vapid_invalid" }, { status: 500 });
  }

  const { data, error } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .eq("user_id", userId);
  if (error) {
    console.error("[push] test: reading subscriptions failed");
    return NextResponse.json({ ok: false, error: "subscriptions_failed" }, { status: 500 });
  }
  const subs = (data ?? []) as SubscriptionRow[];
  const counts = await sendToSubscriptions(admin, vapid, subs, TEST_PAYLOAD, TEST_TTL_SECONDS);
  console.log(`[push] test: subscriptions ${subs.length}, sent ${counts.sent}, failed ${counts.failed}, removed ${counts.removed}`);
  return NextResponse.json({ ok: true, subscriptions: subs.length, ...counts });
}
