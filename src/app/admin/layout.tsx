import type { ReactNode } from "react";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <div className="contents" data-mix-admin="">{children}</div>;
}
