"use client";

import { useEffect } from "react";
// Bundled with the app (@fontsource), not fetched from Google Fonts.
import "@fontsource/zen-maru-gothic/400.css";
import "@fontsource/zen-maru-gothic/500.css";
import "@fontsource/zen-maru-gothic/700.css";

// Zen Maru Gothic is only used by the marine and sakura themes (see
// app/gyokan-themes.css). Mounting this component adds its font-variable
// class (defined in app/fonts.css) to <html> so descendants can resolve
// --font-zen-maru-gothic; it is dynamically imported so its CJK @font-face
// CSS is only fetched by visitors actually using one of those two themes.
const ZEN_MARU_GOTHIC_VARIABLE_CLASS = "gyokan-fontvar-zen-maru-gothic";

export default function ZenMaruGothicLoader() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add(ZEN_MARU_GOTHIC_VARIABLE_CLASS);
    return () => {
      root.classList.remove(ZEN_MARU_GOTHIC_VARIABLE_CLASS);
    };
  }, []);

  return null;
}
