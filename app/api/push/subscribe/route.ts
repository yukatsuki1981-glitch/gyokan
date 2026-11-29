import { NextResponse } from "next/server";
import {
  SUPABASE_ENV,
  badRequest,
  createAdminClient,
  isValidTimeZone,
  notConfigured,
  readEnv,
  readJson,
  unauthorized,
  userIdFromRequest,
} from "@/lib/push/server";

// Registers this browser as a place to receive my notifications.
// Body: { subscription: { endpoint, keys: { p256dh, auth } }, timezone, userAgent }
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ENDPOINT = 2048;
const MAX_KEY = 256;
const MAX_USER_AGENT = 512;

function str(value: unknown, max: number): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= max ? value : null;
}

export async function POST(request: Request) {
  const config = readEnv(SUPABASE_ENV);
  if (!config.ok) return notConfigured(config.missing);
  const admin = createAdminClient(config.env.NEXT_PUBLIC_SUPABASE_URL, config.env.SUPABASE_SERVICE_ROLE_KEY);

  const userId = await userIdFromRequest(admin, request);
  if (!userId) return unauthorized();

  const body = (await readJson(request)) as {
    subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    timezone?: unknown;
    userAgent?: unknown;
  } | null;
  const endpoint = str(body?.subscription?.endpoint, MAX_ENDPOINT);
  const p256dh = str(body?.subscription?.keys?.p256dh, MAX_KEY);
  const auth = str(body?.subscription?.keys?.auth, MAX_KEY);
  if (!endpoint || !endpoint.startsWith("https://") || !p256dh || !auth) return badRequest("invalid_subscription");
  const userAgent = typeof body?.userAgent === "string" ? body.userAgent.slice(0, MAX_USER_AGENT) : null;

  // By endpoint: a row of another account (same browser, other login) moves
  // to me, so notifications go to whoever is signed in now.
  const { error: subError } = await admin.from("push_subscriptions").upsert(
    { user_id: userId, endpoint, p256dh, auth, user_agent: userAgent, last_seen_at: new Date().toISOString() },
    { onConflict: "endpoint" },
  );
  if (subError) {
    console.error("[push] subscribe: saving the subscription failed");
    return NextResponse.json({ ok: false, error: "save_failed" }, { status: 500 });
  }

  // Settings: the time zone is updated only with a valid IANA name. Without
  // one, the row is still made (with the defaults) when missing.
  const timezoneOk = isValidTimeZone(body?.timezone);
  const { error: setError } = timezoneOk
    ? await admin.from("notification_settings").upsert({ user_id: userId, timezone: body!.timezone as string }, { onConflict: "user_id" })
    : await admin.from("notification_settings").upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (setError) {
    console.error("[push] subscribe: saving the settings failed");
    return NextResponse.json({ ok: false, error: "settings_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, timezoneUpdated: timezoneOk });
}
