"use client";

import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { CATALOG_HINTS_DOC, matchCatalogHints } from "@/lib/catalogHints";
import { normalizeText } from "@/lib/intake/search";
import { searchQuestionText } from "@/lib/whatsapp";
import { AskWhatsAppButton } from "@/components/features/AskWhatsAppButton";

// Busca sem resultado (#477): em vez de só "nenhum produto", convida a
// pedir para verificar na loja física. Se a fila do Lançamento tem um item
// parecido (com estoque e ainda não publicado), mostra até 3 nomes. Diz
// "podemos verificar", nunca "temos": o site não promete o que não conferiu.

const CACHE_KEY = "mix-catalog-hints";
let memo: Promise<string[]> | null = null;

// Lido só quando uma busca volta vazia, uma vez por visita (#399, #462).
export function loadCatalogHints(): Promise<string[]> {
  if (memo) return memo;
  memo = (async () => {
    try {
      const cached = sessionStorage.getItem(CACHE_KEY);
      if (cached) return JSON.parse(cached) as string[];
    } catch {}
    const snap = await getDoc(doc(db, CATALOG_HINTS_DOC.collection, CATALOG_HINTS_DOC.id));
    const names = snap.exists() && Array.isArray(snap.data().names) ? (snap.data().names as string[]) : [];
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(names));
    } catch {}
    return names;
  })().catch((err) => {
    console.error("Erro ao ler o índice da loja:", err);
    memo = null; // tenta de novo na próxima busca
    return [];
  });
  return memo;
}

// Só para os testes.
export function resetCatalogHintsCache() {
  memo = null;
}

const DEBOUNCE_MS = 400;

export function EmptySearchHelp({
  query,
  family,
}: {
  query: string;
  // Família da página (ex.: "fita"): só sugere itens dela.
  family?: string;
}) {
  const term = query.trim();
  const [found, setFound] = useState<{ term: string; names: string[] } | null>(null);

  useEffect(() => {
    if (term.length < 2) return;
    let alive = true;
    const t = setTimeout(() => {
      loadCatalogHints().then((all) => {
        if (!alive) return;
        const prefix = family ? normalizeText(family) : "";
        const pool = prefix ? all.filter((n) => normalizeText(n).startsWith(prefix)) : all;
        setFound({ term, names: matchCatalogHints(pool, term) });
      });
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [term, family]);

  if (!term) return null;
  const names = found?.term === term ? found.names : [];

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-8 text-center">
      {names.length > 0 ? (
        <>
          <p className="text-sm text-slate-700">
            &ldquo;{term}&rdquo; ainda não está no site, mas{" "}
            <strong>podemos verificar na loja física</strong>. Parecidos que a loja costuma ter:
          </p>
          <ul className="text-sm font-medium text-slate-800">
            {names.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <AskWhatsAppButton
            className="w-auto"
            label="Pedir para verificar no WhatsApp"
            text={searchQuestionText(term, names[0])}
          />
        </>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            Não encontramos &ldquo;{term}&rdquo; no site. Talvez a gente tenha na loja:
          </p>
          <AskWhatsAppButton className="w-auto" text={searchQuestionText(term)} />
        </>
      )}
    </div>
  );
}
