import type { Metadata } from "next";
import type { ReactNode } from "react";

/** Painel administrativo (#997): pede aos buscadores que não indexem a página nem sigam seus links. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <div className="contents" data-mix-admin="">{children}</div>;
}
