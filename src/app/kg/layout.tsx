// The root layout uses inline styles and a narrow column. The graph explorer needs Tailwind and the full screen.
import type { ReactNode } from "react";
import "../globals.css";

export const metadata = { title: "La mémoire de Brévane" };

export default function KgLayout({ children }: { children: ReactNode }) {
  return <div className="fixed inset-0 overflow-auto bg-stone-50">{children}</div>;
}
