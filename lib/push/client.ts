"use client";

// Web Push — the browser side for the settings screen: whether this device
// can get notifications, turning them on / off (public/sw.js + the routes in
// app/api/push/), the test notification, and my notification_settings row.
//
// The access token for the API comes from onAuthStateChange only — never
// getSession() (see CLAUDE.md).

import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { isMissingTableError } from "@/lib/gyokan/schema-compat";

// Public (not a secret): the browser needs it to subscribe. Read statically
// so Next.js puts it into the bundle.
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const SW_URL = "/sw.js";

export type PushStatus =
  | "checking"
  /** This browser has no Web Push. */
  | "unsupported"
  /** iPhone / iPad in a Safari tab: only an app added to the home screen gets notifications. */
  | "ios_needs_home_screen"
  /** The app has no public key yet (environment variable not set). */
  | "not_configured"
  /** Not asked yet (or asked and dismissed). */
  | "default"
  /** The person refused: only the browser / OS settings can undo it. */
  | "denied"
  /** Allowed, but this device is not registered. */
  | "granted_off"
  | "on";

export type NotificationPrefs = {
  morningEnabled: boolean;
  /** "HH:MM" */
  morningTime: string;
  eveningEnabled: boolean;
  eveningTime: string;
  includeTitles: boolean;
};

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  morningEnabled: true,
  morningTime: "08:00",
  eveningEnabled: false,
  eveningTime: "20:00",
  includeTitles: true,
};

/** null = loading; "missing" = this database has no notification_settings table yet. */
export type PrefsState = NotificationPrefs | "missing" | "error" | null;

function isIOS(): boolean {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  // iPadOS reports itself as a Mac.
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(SW_URL);
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function deviceTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

function hhmm(value: unknown, fallback: string): string {
  return typeof value === "string" && /^\d{2}:\d{2}/.test(value) ? value.slice(0, 5) : fallback;
}

async function detectStatus(): Promise<PushStatus> {
  if (typeof window === "undefined") return "checking";
  if (isIOS() && !isStandalone()) return "ios_needs_home_screen";
  if (!pushSupported()) return "unsupported";
  if (!VAPID_PUBLIC_KEY) return "not_configured";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "default";
  try {
    return (await currentSubscription()) ? "on" : "granted_off";
  } catch {
    return "granted_off";
  }
}

type ApiResult = { ok: boolean; status: number; data: Record<string, unknown> | null };

export function usePushNotifications(userId: string | null | undefined) {
  const [status, setStatus] = useState<PushStatus>("checking");
  const [prefs, setPrefs] = useState<PrefsState>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const tokenRef = useRef<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Access token from onAuthStateChange (INITIAL_SESSION, TOKEN_REFRESHED, …).
  useEffect(() => {
    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event: AuthChangeEvent, session: Session | null) => {
      tokenRef.current = session?.access_token ?? null;
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;
    void detectStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // My settings row (none yet = the defaults).
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await createClient()
        .from("notification_settings")
        .select("morning_enabled, morning_time, evening_enabled, evening_time, include_titles")
        .eq("user_id", userId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        if (isMissingTableError(error)) {
          setPrefs("missing");
        } else {
          console.error("[push] loading notification settings failed", error.code);
          setPrefs("error");
        }
        return;
      }
      setPrefs(
        data
          ? {
              morningEnabled: data.morning_enabled !== false,
              morningTime: hhmm(data.morning_time, DEFAULT_NOTIFICATION_PREFS.morningTime),
              eveningEnabled: data.evening_enabled === true,
              eveningTime: hhmm(data.evening_time, DEFAULT_NOTIFICATION_PREFS.eveningTime),
              includeTitles: data.include_titles !== false,
            }
          : DEFAULT_NOTIFICATION_PREFS,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  const callApi = useCallback(async (path: string, body: unknown): Promise<ApiResult> => {
    const token = tokenRef.current;
    if (!token) return { ok: false, status: 401, data: null };
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      return { ok: res.ok && data?.ok === true, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: null };
    }
  }, []);

  const apiErrorText = (result: ApiResult) => {
    if (result.status === 401) return "ログインの確認ができませんでした。いちどログインし直してください。";
    if (result.data?.error === "not_configured" || result.data?.error === "vapid_invalid") {
      return "通知の準備が、まだできていません。しばらくしてから、もう一度お試しください。";
    }
    if (result.status === 0) return "通信できませんでした。電波のよいところで、もう一度お試しください。";
    return "うまくいきませんでした。もう一度お試しください。";
  };

  /** Asks for permission (must run from a tap), subscribes this device, and registers it. */
  const enable = useCallback(async () => {
    if (!pushSupported() || !VAPID_PUBLIC_KEY) return;
    setMessage(null);
    setBusy(true);
    try {
      // First thing after the tap: iPhone only shows the prompt for a direct tap.
      const permission =
        Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "default");
        if (permission !== "denied") setMessage({ tone: "info", text: "通知が許可されなかったため、オンにしていません。" });
        return;
      }
      const registration = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
      await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        }));
      const json = subscription.toJSON();
      const result = await callApi("/api/push/subscribe", {
        subscription: { endpoint: json.endpoint, keys: json.keys },
        timezone: deviceTimeZone(),
        userAgent: navigator.userAgent,
      });
      if (!result.ok) {
        // Not registered on the server: don't leave a subscription nobody uses.
        await subscription.unsubscribe().catch(() => undefined);
        setStatus("granted_off");
        setMessage({ tone: "error", text: apiErrorText(result) });
        return;
      }
      setStatus("on");
      setMessage({ tone: "info", text: "この端末で、予定のまとめの通知を受け取ります。" });
    } catch (err) {
      console.error("[push] turning notifications on failed", err instanceof Error ? err.name : "");
      setStatus(await detectStatus());
      setMessage({ tone: "error", text: "通知をオンにできませんでした。もう一度お試しください。" });
    } finally {
      setBusy(false);
    }
  }, [callApi]);

  /** Stops notifications on this device (server row first, then the browser's subscription). */
  const disable = useCallback(
    async (options?: { quiet?: boolean }) => {
      if (!pushSupported()) return;
      if (!options?.quiet) {
        setMessage(null);
        setBusy(true);
      }
      try {
        const subscription = await currentSubscription();
        if (subscription) {
          const result = await callApi("/api/push/unsubscribe", { endpoint: subscription.endpoint });
          await subscription.unsubscribe().catch(() => undefined);
          // The server row of an unsubscribed browser goes away by itself at
          // the next send (the push service answers 410).
          if (!result.ok && !options?.quiet) console.error("[push] unsubscribe on the server failed", result.status);
        }
        if (!options?.quiet) {
          setStatus(Notification.permission === "granted" ? "granted_off" : await detectStatus());
          setMessage({ tone: "info", text: "この端末の通知を止めました。" });
        }
      } catch (err) {
        console.error("[push] turning notifications off failed", err instanceof Error ? err.name : "");
        if (!options?.quiet) setMessage({ tone: "error", text: "通知を止められませんでした。もう一度お試しください。" });
      } finally {
        if (!options?.quiet) setBusy(false);
      }
    },
    [callApi],
  );

  const sendTest = useCallback(async () => {
    setMessage(null);
    setBusy(true);
    try {
      const result = await callApi("/api/push/test", {});
      if (!result.ok) {
        setMessage({ tone: "error", text: apiErrorText(result) });
        return;
      }
      const sent = Number(result.data?.sent ?? 0);
      const subscriptions = Number(result.data?.subscriptions ?? 0);
      setMessage(
        sent > 0
          ? { tone: "info", text: "テスト通知を送りました。少し待つと、届きます。" }
          : subscriptions === 0
            ? { tone: "error", text: "通知を受け取る端末が、登録されていません。「通知を受け取る」を押してください。" }
            : { tone: "error", text: "テスト通知を送れませんでした。もう一度お試しください。" },
      );
      if (result.data?.removed && Number(result.data.removed) > 0) setStatus(await detectStatus());
    } finally {
      setBusy(false);
    }
  }, [callApi]);

  /** Saves my settings row (only mine: RLS). Times are saved a moment after the last change. */
  const updatePrefs = useCallback(
    (next: NotificationPrefs, options?: { debounce?: boolean }) => {
      if (!userId) return;
      setPrefs(next);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const save = async () => {
        const { error } = await createClient()
          .from("notification_settings")
          .upsert(
            {
              user_id: userId,
              morning_enabled: next.morningEnabled,
              morning_time: next.morningTime,
              evening_enabled: next.eveningEnabled,
              evening_time: next.eveningTime,
              include_titles: next.includeTitles,
            },
            { onConflict: "user_id" },
          );
        if (error) {
          console.error("[push] saving notification settings failed", error.code);
          setMessage({ tone: "error", text: "通知の設定を保存できませんでした。もう一度お試しください。" });
        }
      };
      if (options?.debounce) saveTimer.current = setTimeout(() => void save(), 600);
      else void save();
    },
    [userId],
  );

  return { status, prefs, busy, message, enable, disable, sendTest, updatePrefs };
}
