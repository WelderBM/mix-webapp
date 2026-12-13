import type { Metadata } from "next";
import type { ReactNode } from "react";

/**
 * Rastreio sem login (#636): a URL carrega o ID do pedido, então a rota
 * inteira (`/meu-pedido` e `/meu-pedido/<id>`) fica fora dos buscadores
 * e não vaza a URL no Referer. Espelho em HTML dos headers
 * X-Robots-Tag/Referrer-Policy do next.config.ts — quem lê só o header
 * ou só o meta encontra a mesma regra.
 */
export const metadata: Metadata = {
  title: "Meu pedido",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function MeuPedidoLayout({ children }: { children: ReactNode }) {
  return children;
}
