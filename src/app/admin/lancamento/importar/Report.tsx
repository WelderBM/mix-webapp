import { useState } from "react";
import type { PdfReport } from "@/lib/intake/pdf";
import type { IntakeItem } from "@/types/intake";
import type { IntakeWrite } from "@/lib/intake/merge";
import { Button } from "@/components/ui/button";

export type Report = Omit<PdfReport, "rows"> & {
  source: "pdf" | "xlsx";
  parsed: number;
  duplicates: number;
};

const formatCost = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function missingDeclaredTotal(report: Report) {
  return report.source === "pdf" && report.declaredTotal == null;
}

export function partial(report: Report) {
  return (
    report.rejected.length > 0 ||
    report.duplicates > 0 ||
    missingDeclaredTotal(report) ||
    (report.declaredTotal != null && report.parsed !== report.declaredTotal)
  );
}

export function Preview({ report, existing, writes }: {
  report: Report;
  existing: Map<string, IntakeItem>;
  writes: IntakeWrite[];
}) {
  const [limit, setLimit] = useState(50);
  const changes = writes.filter((w) => !w.isNew && w.data.inLatestImport !== false);
  return <>
    <p>{report.parsed.toLocaleString("pt-BR")} linhas lidas
      {report.declaredTotal != null
        ? " · Total declarado " + report.declaredTotal.toLocaleString("pt-BR")
        : report.source === "pdf" && " · Total declarado ausente"}
      {" · "}{report.rejected.length.toLocaleString("pt-BR")} rejeitadas</p>
    {partial(report) && <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      {missingDeclaredTotal(report) &&
        <p>Rodapé com o total de produtos não encontrado no PDF (arquivo pode estar incompleto).</p>}
      {report.declaredTotal != null && report.parsed !== report.declaredTotal &&
        <p>A contagem diverge do rodapé.</p>}
      {report.duplicates > 0 && <p>{report.duplicates} ocorrência(s) repetida(s). Vale a primeira ocorrência.</p>}
      <p>Importação parcial. Ausências e estoque do montador de balões serão preservados.
        A conferência geral continuará pendente.</p>
      {report.rejected.length > 0 && <div tabIndex={0} role="region" aria-label="Linhas rejeitadas"
        className="max-h-40 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ul>
          {report.rejected.map((r) => <li key={r.page + "-" + r.line}>
            Página {r.page}, linha {r.line} · {r.reason}
          </li>)}
        </ul>
      </div>}
    </div>}
    <p className="text-sm">O custo é interno. Preços de venda revisados permanecem inalterados.</p>
    {changes.length > 0 && <details className="text-sm">
      <summary className="cursor-pointer rounded-md py-2.5 font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Conferir alterações por código ({changes.length.toLocaleString("pt-BR")})
      </summary>
      <div tabIndex={0} role="region" aria-label="Alterações por código"
        className="max-h-64 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ul className="divide-y">
          {changes.slice(0, limit).map(({ id, data }) => {
            const prev = existing.get(id);
            if (!prev) return null;
            return <li key={id} className="break-words py-2">
              <strong>{id} · {prev.name}</strong>
              {data.name != null && " → " + data.name}
              {data.brand !== undefined && <p>Marca {prev.brand ?? "—"} → {data.brand ?? "—"}</p>}
              {data.sourceRef !== undefined && <p>Referência {prev.sourceRef ?? "—"} → {data.sourceRef ?? "—"}</p>}
              {data.stock != null && (
                <p>Estoque {prev.stock.toLocaleString("pt-BR")} → {data.stock.toLocaleString("pt-BR")}</p>
              )}
              {data.unitCost != null && (
                <p>Custo unitário {formatCost(prev.unitCost)} → {formatCost(data.unitCost)}</p>
              )}
            </li>;
          })}
        </ul>
      </div>
      {changes.length > limit && (
        <Button
          type="button"
          variant="outline"
          className="mt-2 h-11 w-full"
          onClick={() => setLimit(limit + 50)}
        >
          Mostrar mais alterações
        </Button>
      )}
    </details>}
  </>;
}
