import { useDeferredValue, useMemo, useState } from "react";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { IntakeItem } from "@/types/intake";
import { searchCodeName } from "@/lib/intake/codeNameSearch";
import { Button } from "@/components/ui/button";

export function directoryEntry({
  sourceCode, name, sourceRef, brand, stock, status, productId, inLatestImport,
}: IntakeItem) {
  return { code: sourceCode, name, ref: sourceRef, brand, stock, status, productId, inLatestImport };
}

export function Directory() {
  const [entries, setEntries] = useState<ReturnType<typeof directoryEntry>[]>();
  const [date, setDate] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const term = useDeferredValue(query);
  const results = useMemo(() => searchCodeName(entries ?? [], term), [entries, term]);

  async function load() {
    setLoading(true);
    setError(false);
    try {
      const [items, meta] = await Promise.all([
        getDocs(collection(db, "intake_items")),
        getDoc(doc(db, "intake_meta", "import")),
      ]);
      const data = meta.data();
      const stamp = data?.lastDirectoryImportAt ?? data?.lastImportedAt;
      setDate(stamp?.toDate().toLocaleString("pt-BR"));
      setEntries(items.docs.map((item) => directoryEntry(item.data() as IntakeItem)));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="space-y-2 rounded-xl border bg-white p-4 text-sm">
      <Button variant="outline" className="h-11" disabled={loading} aria-busy={loading} onClick={load}>
        {loading ? "Consultando…" : entries ? "Atualizar consulta" : "Consultar código ou nome"}
      </Button>
      {loading && <span role="status" className="sr-only">Consultando código ou nome…</span>}
      {error && <p role="alert">Não foi possível ler a fila. Tente novamente.</p>}
      {entries && <>
        <p>{entries.length.toLocaleString("pt-BR")} produtos · Última importação {date ?? "sem data"}</p>
        <input type="search" aria-label="Código ou nome" placeholder="Código ou nome"
          className="h-11 w-full rounded-lg border px-3 text-base"
          value={query} onChange={(event) => setQuery(event.target.value)} />
        {term.trim() && !results.length && <p>Nenhum produto encontrado.</p>}
        {results.length === 50 && <p>Exibindo até 50 resultados. Refine a busca.</p>}
        <ul className="max-h-96 divide-y overflow-y-auto">
          {results.map(({ item }) => (
            <li key={item.code} className="break-words py-2">
              <strong>{item.code} · {item.name}</strong>
              <p>{item.brand && item.brand + " · "}Estoque {item.stock.toLocaleString("pt-BR")}</p>
              <p>Fila · {item.status}{item.productId && " · Site " + item.productId}
                {!item.inLatestImport && " · Ausente na última conferência completa"}</p>
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}
