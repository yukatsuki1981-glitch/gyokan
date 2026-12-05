import type { ReactNode } from "react";
// Klee One, bundled with the app (@fontsource); --font-klee-one comes from
// the gyokan-fontvar-klee-one class in app/fonts.css.
import "@fontsource/klee-one/400.css";
import "@fontsource/klee-one/600.css";

export default function DiaryLayout({ children }: { children: ReactNode }) {
  return <div className="gyokan-fontvar-klee-one">{children}</div>;
}
