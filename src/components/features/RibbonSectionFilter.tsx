import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RibbonFacet } from "@/lib/ribbon-facets";

// Busca + filtros da loja de fitas. #345 criou; #454 trocou a linha técnica
// (Maxi, Master…) por TAMANHO e ACABAMENTO, que se combinam. Os chips rolam
// de lado no celular, para não ocupar várias linhas da tela.
function ChipRow({
  label,
  allLabel,
  total,
  items,
  value,
  onChange,
}: {
  label: "Tamanho" | "Acabamento";
  allLabel: string;
  total: number;
  items: RibbonFacet[];
  value: string;
  onChange: (key: string) => void;
}) {
  if (items.length < 2 && !value) return null;
  const chip = (key: string, text: string, count: number) => (
    <button
      key={key || "todos"}
      type="button"
      aria-label={`${text} (${count}), ${label}`}
      aria-pressed={value === key}
      onClick={() => onChange(key)}
      className={cn(
        "min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors",
        value === key
          ? "border-primary bg-primary text-white"
          : "border-slate-200 bg-white text-slate-700 hover:border-primary",
      )}
    >
      {text} <span className={value === key ? "text-white" : "text-slate-500"}>({count})</span>
    </button>
  );
  return (
    <div>
      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500" id={`chips-${label}`}>
        {label}
      </p>
      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
        role="group"
        aria-labelledby={`chips-${label}`}
      >
        {chip("", allLabel, total)}
        {items.map((s) => chip(s.key, s.label, s.count))}
      </div>
    </div>
  );
}

export function RibbonSectionFilter({
  sizes,
  finishes,
  sizeTotal,
  finishTotal,
  size,
  onSize,
  finish,
  onFinish,
  query,
  onQuery,
}: {
  sizes: RibbonFacet[];
  finishes: RibbonFacet[];
  sizeTotal: number;
  finishTotal: number;
  size: string;
  onSize: (key: string) => void;
  finish: string;
  onFinish: (key: string) => void;
  query: string;
  onQuery: (q: string) => void;
}) {
  return (
    <div className="mb-4 space-y-3">
      <label className="relative block">
        <span className="sr-only">Buscar fita</span>
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Buscar cor ou estampa"
          title="Buscar cor ou estampa (ex.: rosa, xadrez)"
          className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-base outline-none focus:border-primary"
        />
      </label>
      <ChipRow label="Tamanho" allLabel="Todos" total={sizeTotal} items={sizes} value={size} onChange={onSize} />
      <ChipRow label="Acabamento" allLabel="Todos" total={finishTotal} items={finishes} value={finish} onChange={onFinish} />
    </div>
  );
}
