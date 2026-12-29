// Botão de "Mostrar mais" das listas da loja (#345, padrão do #451). Some
// quando acabou. "Mostrando N de M" é anunciado ao leitor de tela.
export function ShowMoreButton({
  remaining,
  pageSize,
  onClick,
  shown,
  total,
  variant = "list",
}: {
  remaining: number;
  pageSize: number;
  onClick: () => void;
  shown?: number;
  total?: number;
  // "options": chips/cartões de escolha ("Ver todas as N opções").
  variant?: "list" | "options";
}) {
  const status =
    shown != null && total != null ? (
      <p className="sr-only" aria-live="polite">
        Mostrando {shown} de {total}
      </p>
    ) : null;
  if (remaining <= 0) return status;
  if (variant === "options") {
    return (
      <>
        {status}
        <button
          type="button"
          onClick={onClick}
          className="min-h-11 rounded-full border border-dashed border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:border-primary hover:text-primary outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
        >
          Ver todas as {(total ?? remaining)} opções
        </button>
      </>
    );
  }
  return (
    <div className="mt-6 flex justify-center">
      {status}
      <button
        type="button"
        onClick={onClick}
        className="min-h-11 rounded-full border border-slate-300 bg-white px-6 text-sm font-semibold text-slate-700 hover:border-primary hover:text-primary outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
      >
        Mostrar mais {Math.min(pageSize, remaining)}{" "}
        <span className="font-normal text-slate-500">(faltam {remaining})</span>
      </button>
    </div>
  );
}
