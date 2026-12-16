import { useState } from "react";
import type { PdfReport } from "@/lib/intake/pdf";
import type { IntakeItem } from "@/types/intake";
import type { IntakeWrite } from "@/lib/intake/merge";

export type Report = Omit<PdfReport, "rows"> & { parsed: number; duplicates: number };

export function partial(report: Report) {
  return report.rejected.length > 0 || report.duplicates > 0 ||
    (report.declaredTotal != null && report.parsed !== report.declaredTotal);
}

export function Preview({ report, existing, writes }: {
  report: Report;
  existing: Map<string, IntakeItem>;
  writes: IntakeWrite[];
}) {
  const [limit, setLimit] = useState(50);
  const changes = writes.filter((w) => !w.isNew && w.data.inLatestImport !== false);
  return <>
    <p>{report.parsed} linhas lidas
      {report.declaredTotal != null && " · Total declarado " + report.declaredTotal}
      {" · "}{report.rejected.length} rejeitadas</p>
    {partial(report) && <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      {report.declaredTotal != null && report.parsed !== report.declaredTotal &&
        <p>A contagem diverge do rodapé.</p>}
      {report.duplicates > 0 && <p>{report.duplicates} ocorrência(s) repetida(s). Vale a primeira ocorrência.</p>}
      <p>Importação parcial. Ausências e estoque do montador de balões serão preservados.
        A conferência geral continuará pendente.</p>
      <ul className="max-h-40 overflow-auto">
        {report.rejected.map((r) => <li key={r.page + "-" + r.line}>
          Página {r.page}, linha {r.line} · {r.reason}
        </li>)}
      </ul>
    </div>}
    <p className="text-sm">O custo é interno. Preços de venda revisados permanecem inalterados.</p>
    {changes.length > 0 && <details className="text-sm">
      <summary>Conferir alterações por código ({changes.length})</summary>
      <ul className="max-h-64 divide-y overflow-auto">
        {changes.slice(0, limit).map(({ id, data }) => {
          const prev = existing.get(id);
          if (!prev) return null;
          return <li key={id} className="py-2">
            <strong>{id} · {prev.name}</strong>
            {data.name != null && " → " + data.name}
            {data.brand !== undefined && <p>Marca {prev.brand ?? "—"} → {data.brand ?? "—"}</p>}
            {data.sourceRef !== undefined && <p>Referência {prev.sourceRef ?? "—"} → {data.sourceRef ?? "—"}</p>}
            {data.stock != null && <p>Estoque {prev.stock} → {data.stock}</p>}
            {data.unitCost != null && <p>Custo unitário {prev.unitCost} → {data.unitCost}</p>}
          </li>;
        })}
      </ul>
      {changes.length > limit && <button type="button" onClick={() => setLimit(limit + 50)}>Mostrar mais alterações</button>}
    </details>}
  </>;
}
