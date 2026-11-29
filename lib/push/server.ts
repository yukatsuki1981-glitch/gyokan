// Web Push — server-side helpers for the routes under app/api/push/.
// Import ONLY from server code (route handlers): this reads the service role
// key and the VAPID private key. Never import it from a client component.
//
// Logging: only counts and HTTP status codes. Never the secrets, the
// notification text (event titles) or the subscription endpoints.

import { createHash, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import webpush, { type PushSubscription as WebPushSubscription } from "web-push";
import { NextResponse } from "next/server";

// ─── environment ─────────────────────────────────────────────────────────────

type EnvName =
  | "NEXT_PUBLIC_SUPABASE_URL"
  | "SUPABASE_SERVICE_ROLE_KEY"
  | "NEXT_PUBLIC_VAPID_PUBLIC_KEY"
  | "VAPID_PRIVATE_KEY"
  | "VAPID_SUBJECT"
  | "CRON_SECRET";

/** Reads the named variables at request time. Missing ones are listed by name only. */
export function readEnv<N extends EnvName>(
  names: readonly N[],
): { ok: true; env: Record<N, string> } | { ok: false; missing: N[] } {
  const env = {} as Record<N, string>;
  const missing: N[] = [];
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) env[name] = value;
    else missing.push(name);
  }
  return missing.length > 0 ? { ok: false, missing } : { ok: true, env };
}

export function notConfigured(missing: readonly string[]) {
  console.error(`[push] not configured: missing ${missing.join(", ")}`);
  return NextResponse.json(
    { ok: false, error: "not_configured", message: "サーバーの設定(環境変数)が足りません。", missing },
    { status: 500 },
  );
}

export const SUPABASE_ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
export const VAPID_ENV = ["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] as const;

// ─── clients ────────────────────────────────────────────────────────────────

/** Supabase client with the service role (bypasses RLS). Server only. */
export function createAdminClient(url: string, serviceRoleKey: string): SupabaseClient {
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export type VapidDetails = { subject: string; publicKey: string; privateKey: string };

/**
 * Checks the VAPID keys before anything is sent (web-push throws on a bad
 * subject or key). Returns null when they are usable.
 */
export function vapidProblem(vapid: VapidDetails): string | null {
  if (!/^(mailto:|https:\/\/)/.test(vapid.subject)) return "VAPID_SUBJECT must start with mailto: or https://";
  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    return null;
  } catch {
    return "VAPID keys are not valid";
  }
}

// ─── auth ───────────────────────────────────────────────────────────────────

function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Constant-time comparison of the Authorization bearer with the expected secret. */
export function hasBearerSecret(request: Request, secret: string): boolean {
  const given = bearer(request) ?? "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) && given.length > 0;
}

/** The signed-in person from "Authorization: Bearer <Supabase access token>", or null. */
export async function userIdFromRequest(admin: SupabaseClient, request: Request): Promise<string | null> {
  const token = bearer(request);
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

export function unauthorized() {
  return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
}

export function badRequest(error: string) {
  return NextResponse.json({ ok: false, error }, { status: 400 });
}

// ─── payload ────────────────────────────────────────────────────────────────

/** What the Service Worker receives (JSON in the push message). */
export type PushPayload = { title: string; body: string; url: string; tag: string };

export type DueItem = { time: string | null; all_day: boolean; continued: boolean; title: string };
export type DueRow = {
  user_id: string;
  kind: "morning" | "evening";
  target_date: string;
  total_count: number;
  items: DueItem[] | null;
};

/** "09:30" → "9:30" */
function shortTime(hhmm: string): string {
  return hhmm.replace(/^0(\d):/, "$1:");
}

export function summaryPayload(row: DueRow): PushPayload {
  const items = row.items ?? [];
  const total = row.total_count;
  const title = row.kind === "morning" ? `今日の予定(${total}件)` : `明日の予定(${total}件)`;
  // Titles hidden by the person's setting (include_titles = false): count only.
  const titlesHidden = items.length === 0 || items.every((item) => !item.title);
  let body: string;
  if (titlesHidden) {
    body = `予定が${total}件あります`;
  } else {
    const lines = items.map((item) => {
      if (item.all_day) return `終日 ${item.title}`;
      if (item.continued || !item.time) return `続き ${item.title}`;
      return `${shortTime(item.time)} ${item.title}`;
    });
    if (total > items.length) lines.push(`ほか${total - items.length}件`);
    body = lines.join("\n");
  }
  return { title, body, url: "/", tag: `${row.kind}-${row.target_date}` };
}

export const TEST_PAYLOAD: PushPayload = {
  title: "行間",
  body: "通知は、このように届きます。",
  url: "/",
  tag: "test",
};

// ─── sending ────────────────────────────────────────────────────────────────

export type SubscriptionRow = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

export type SendCounts = { sent: number; failed: number; removed: number };

/**
 * Sends one payload to each subscription. A subscription the push service
 * reports as gone (404 / 410) is deleted. Other errors count as failed.
 */
export async function sendToSubscriptions(
  admin: SupabaseClient,
  vapid: VapidDetails,
  subscriptions: SubscriptionRow[],
  payload: PushPayload,
  ttlSeconds: number,
): Promise<SendCounts> {
  const counts: SendCounts = { sent: 0, failed: 0, removed: 0 };
  const gone: string[] = [];
  const body = JSON.stringify(payload);
  await Promise.all(
    subscriptions.map(async (sub) => {
      const target: WebPushSubscription = { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } };
      try {
        await webpush.sendNotification(target, body, { vapidDetails: vapid, TTL: ttlSeconds, urgency: "normal" });
        counts.sent += 1;
      } catch (err) {
        const status = (err as { statusCode?: unknown } | null)?.statusCode;
        if (status === 404 || status === 410) {
          gone.push(sub.id);
        } else {
          counts.failed += 1;
          console.error(`[push] send failed: status ${typeof status === "number" ? status : "none"}`);
        }
      }
    }),
  );
  if (gone.length > 0) {
    const { error, count } = await admin.from("push_subscriptions").delete({ count: "exact" }).in("id", gone);
    if (error) console.error("[push] removing gone subscriptions failed");
    else counts.removed = count ?? gone.length;
  }
  return counts;
}

// ─── input checks ───────────────────────────────────────────────────────────

/** An IANA time zone name the server (and PostgreSQL) understands, e.g. "Asia/Tokyo". */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 64) return false;
  // Names only (no "+09:00" offsets, which pg_timezone_names doesn't list).
  if (value !== "UTC" && !/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
