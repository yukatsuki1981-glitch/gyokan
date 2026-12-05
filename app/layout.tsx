import type { Metadata, Viewport } from "next";
import { PRODUCTION_SITE_URL } from "@/lib/site-url";
import { DEFAULT_THEME_ID, GYOKAN_THEMES, GYOKAN_THEME_STORAGE_KEY } from "@/lib/gyokan/themes";
// Fonts are bundled with the app (@fontsource), never fetched from Google
// Fonts — at build time or at run time. Same faces, weights and
// font-display (swap) as the former next/font/google setup; the CSS
// variables and fallbacks are in ./fonts.css.
import "@fontsource-variable/geist/wght.css";
import "@fontsource/noto-sans-jp/400.css";
import "@fontsource/noto-sans-jp/500.css";
import "@fontsource/noto-sans-jp/700.css";
import "@fontsource/noto-serif-jp/400.css";
import "@fontsource/noto-serif-jp/600.css";
import "@fontsource/noto-serif-jp/700.css";
import "@fontsource/shippori-mincho-b1/400.css";
import "@fontsource/shippori-mincho-b1/600.css";
import "@fontsource/shippori-mincho-b1/700.css";
import "./fonts.css";
import "./globals.css";

// Zen Maru Gothic (marine/sakura themes only) and Klee One (diary route only)
// are intentionally not loaded here — see components/zen-maru-gothic-loader.tsx
// and app/diary/layout.tsx. Loading them globally cost every visitor ~460KB of
// unused CJK font-face CSS regardless of theme or route.
//
// No monospace face is loaded: nothing in the UI renders in one. The themes'
// former --gyokan-font-mono (and its only consumer, .gyokan-tabular) were
// unused, so Geist Mono and DM Mono were downloaded — and preloaded — for
// nothing.
const fontVariables = [
  "gyokan-fontvar-geist-sans",
  "gyokan-fontvar-noto-sans-jp",
  "gyokan-fontvar-noto-serif-jp",
  "gyokan-fontvar-shippori-mincho",
].join(" ");

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? PRODUCTION_SITE_URL,
  ),
  title: "行間",
  description: "行間 — タスク・案件管理",
  manifest: "/manifest.webmanifest",
  // App icons: PNGs in public/icons/, made from public/icons/gyokan-icon.svg.
  icons: {
    icon: [{ url: "/icons/icon-512.png?v=5", sizes: "512x512", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png?v=5", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "行間",
    statusBarStyle: "default",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  // No `themeColor` here on purpose — see the theme-color tag created by
  // themeBootstrapScript below.
};

// Theme id → page background, for the themes the pre-hydration script may apply.
const allowedThemeBootstrapMap = Object.fromEntries(
  GYOKAN_THEMES.filter((t) => t.free).map((t) => [t.id, t.colors.bg]),
);

const themeBootstrapScript = `
(function () {
  try {
    var key = ${JSON.stringify(GYOKAN_THEME_STORAGE_KEY)};
    var fallback = ${JSON.stringify(DEFAULT_THEME_ID)};
    var allowed = ${JSON.stringify(allowedThemeBootstrapMap)};
    var raw = localStorage.getItem(key) || fallback;
    var id = allowed[raw] ? raw : fallback;
    document.documentElement.dataset.theme = id;
    // The browser's status-bar / top-bar color. Without it iOS Safari (and a
    // home-screen web app) tints that strip on its own, which showed as a
    // band darker than the page; it follows the page background, and
    // applyThemeToDocument keeps it in step on theme changes. Created here
    // rather than rendered by React: React re-inserts a head <meta> whose
    // content changed before hydration, leaving two tags.
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", allowed[id] || allowed[fallback]);
  } catch (e) {
    document.documentElement.dataset.theme = ${JSON.stringify(DEFAULT_THEME_ID)};
  }
})();
`;

const chunkRecoveryScript = `
(function () {
  var reloaded = false;
  function maybeReload(reason) {
    if (reloaded) return;
    if (!reason || !/chunk|Loading chunk|dynamically imported module/i.test(String(reason))) return;
    reloaded = true;
    window.location.reload();
  }
  window.addEventListener("error", function (event) {
    maybeReload(event && event.message);
  });
  window.addEventListener("unhandledrejection", function (event) {
    var reason = event && event.reason;
    maybeReload(reason && reason.message ? reason.message : reason);
  });
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ja"
      className={`${fontVariables} h-full antialiased`}
      data-theme={DEFAULT_THEME_ID}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
        <script dangerouslySetInnerHTML={{ __html: chunkRecoveryScript }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
