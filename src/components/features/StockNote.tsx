"use client";

import { useEffect, useState } from "react";
import { stockFreshness, type StockFreshness } from "@/lib/stockFreshness";
import { AskWhatsAppButton } from "@/components/features/AskWhatsAppButton";

// Texto honesto de estoque (#460). Só afirma "conferido" até N dias depois
// da última importação do Noturno; depois, só oferece confirmar no WhatsApp.
// O cálculo é feito no navegador (depois de montar): a página é ISR, e o
// "hoje/ontem" do HTML guardado ficaria velho.
export function StockNote({
  checkedAt,
  freshDays,
  question,
  soldOut = false,
}: {
  checkedAt: string | null;
  freshDays?: number;
  question: string;
  // Produto esgotado: não fala em "estoque conferido" (revisão do #465).
  soldOut?: boolean;
}) {
  const [state, setState] = useState<StockFreshness | null>(null);
  useEffect(() => {
    const ms = checkedAt ? Date.parse(checkedAt) : NaN;
    setState(
      soldOut
        ? { kind: "unknown" }
        : stockFreshness(Number.isFinite(ms) ? ms : null, freshDays, Date.now())
    );
  }, [checkedAt, freshDays, soldOut]);

  return (
    <div className="mt-4 space-y-2 text-center" aria-live="polite">
      <p className="min-h-5 text-sm text-slate-600">
        {state?.kind === "fresh"
          ? `Estoque conferido ${state.when}. Quer ter certeza? Fale com a gente.`
          : state
          ? "Confirme a disponibilidade no WhatsApp."
          : ""}
      </p>
      <AskWhatsAppButton text={question} />
    </div>
  );
}
