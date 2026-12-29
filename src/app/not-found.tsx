import type { Metadata } from "next";
import Link from "next/link";

// A página 404 padrão do Next.js é em inglês e não oferece um caminho de volta à loja.
export const metadata: Metadata = {
  title: "Página não encontrada",
  description: "Não encontramos a página que você procurou na Mix Novidades.",
};

export default function NotFound() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-bold text-slate-800">
        Página não encontrada
      </h1>
      <p className="text-slate-600">O endereço pode ter mudado ou não existir.</p>
      <Link
        href="/"
        className="rounded-lg bg-brand px-5 py-3 font-semibold text-white hover:underline"
      >
        Voltar para a loja
      </Link>
    </div>
  );
}
