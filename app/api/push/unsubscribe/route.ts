import { NextResponse } from "next/server";
import {
  SUPABASE_ENV,
  badRequest,
  createAdminClient,
  notConfigured,
  readEnv,
  readJson,
  unauthorized,
  userIdFromRequest,
} from "@/lib/push/server";

// Stops notifications to one browser. Body: { endpoint }
// Only my own row is deleted.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const config = readEnv(SUPABASE_ENV);
  if (!config.ok) return notConfigured(config.missing);
  const admin = createAdminClient(config.env.NEXT_PUBLIC_SUPABASE_URL, config.env.SUPABASE_SERVICE_ROLE_KEY);

  const userId = await userIdFromRequest(admin, request);
  if (!userId) return unauthorized();

  const body = (await readJson(request)) as { endpoint?: unknown } | null;
  const endpoint = typeof body?.endpoint === "string" && body.endpoint.length > 0 ? body.endpoint : null;
  if (!endpoint) return badRequest("invalid_endpoint");

  const { error, count } = await admin
    .from("push_subscriptions")
    .delete({ count: "exact" })
    .eq("user_id", userId)
    .eq("endpoint", endpoint);
  if (error) {
    console.error("[push] unsubscribe: delete failed");
    return NextResponse.json({ ok: false, error: "delete_failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, removed: count ?? 0 });
}
