"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  doc,
  documentId,
  getDocsFromServer,
  query,
  runTransaction,
  where,
} from "firebase/firestore";
import { ArrowRight, Loader2, Ruler } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/firebase";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { Product } from "@/types";
import type { IntakeItem } from "@/types/intake";
import {
  balloonSizeApprovalStale,
  balloonSizePendingStillValid,
  balloonSizePlan,
  balloonSizeRowChecked,
  balloonSizeRowKey,
  balloonSizeSeedApprovals,
  balloonSizeWriteDecision,
  needsBalloonSize,
  type BalloonSizeApprovals,
  type IntakeBalloonSource,
  type ProductsLoadStatus,
} from "@/lib/balloonSizePlan";

// Tamanho dos balões já publicados sem medida (#455): prévia antes → depois,
// tirada do nome original no Noturno. Só grava `balloonSizeLabel` dos marcados;
// nome, preço e estoque ficam como estão.

const IN_LIMIT = 30;

export type { ProductsLoadStatus };

interface BalloonSizeMigrationProps {
  products: Product[];
  // Default seguro: sem o sinal, trata como ainda carregando para nunca exibir
  // um falso "Nenhum balão para completar" nem liberar a gravação.
  productsStatus?: ProductsLoadStatus;
}

export function BalloonSizeMigration({
  products,
  productsStatus = "loading",
}: BalloonSizeMigrationProps) {
  const [open, setOpen] = useState(false);
  const [intake, setIntake] = useState<Record<string, IntakeBalloonSource>>({});
  const [resolvedCodes, setResolvedCodes] = useState<Set<string>>(() => new Set());
  // Leitura incompleta: a prévia sairia parcial. Bloqueia o "Aplicar" (lição do #468).
  const [intakeError, setIntakeError] = useState(false);
  // Marcações vinculadas à proposta exibida (ver balloonSizePlan.ts).
  const [approvals, setApprovals] = useState<BalloonSizeApprovals>({});
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // Geração da sessão de abertura + controle síncrono de códigos resolvidos e
  // em voo. Mudança ao vivo de `products` não cancela leituras da mesma
  // abertura; só fechar/reabrir ou desmontar avança a geração e descarta
  // resultados de sessões antigas.
  const sessionGenRef = useRef(0);
  const resolvedRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Set<string>>(new Set());

  const resetSession = () => {
    sessionGenRef.current += 1;
    resolvedRef.current = new Set();
    inFlightRef.current = new Set();
    setIntake({});
    setResolvedCodes(new Set());
    setIntakeError(false);
    setApprovals({});
  };

  const closeDialog = () => {
    resetSession();
    setOpen(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (saving) return;
    if (!nextOpen) {
      closeDialog();
    } else {
      setOpen(true);
    }
  };

  useEffect(() => {
    return () => {
      sessionGenRef.current += 1;
      resolvedRef.current.clear();
      inFlightRef.current.clear();
    };
  }, []);

  const productsReady = productsStatus === "ready";
  const productsError = productsStatus === "error";

  const candidates = useMemo(() => products.filter(needsBalloonSize), [products]);
  const candidateCodes = useMemo(
    () => [...new Set(candidates.map((p) => p.sourceCode as string))],
    [candidates]
  );
  const hasUnresolved = useMemo(
    () => candidateCodes.some((c) => !resolvedCodes.has(c)),
    [candidateCodes, resolvedCodes]
  );
  const isLoading = !productsReady || hasUnresolved;
  const blocked = productsError || intakeError;

  // Plano com tudo o que já foi lido, mesmo enquanto um código novo carrega:
  // é contra ele que cada gravação pendente é conferida (duplicidade nova de
  // código já resolvido aparece aqui na hora).
  const livePlan = useMemo(
    () => (intakeError ? [] : balloonSizePlan(candidates, intake)),
    [intakeError, candidates, intake]
  );
  // Plano exibido: só com a lista confirmada e todos os códigos lidos.
  const plan = useMemo(
    () => (isLoading || blocked ? [] : livePlan),
    [isLoading, blocked, livePlan]
  );

  // Registra a proposta exibida de cada linha nova; se ela mudar depois, a
  // marcação positiva perde a validade.
  useEffect(() => {
    if (plan.length === 0) return;
    setApprovals((prev) => balloonSizeSeedApprovals(plan, prev));
  }, [plan]);

  // Estado ao vivo para o laço de gravação (que roda entre renders).
  const livePlanRef = useRef(livePlan);
  const approvalsRef = useRef(approvals);
  const productsReadyRef = useRef(productsReady);
  useEffect(() => {
    livePlanRef.current = livePlan;
    approvalsRef.current = approvals;
    productsReadyRef.current = productsReady;
  });

  // Nome e família de cada candidato pela fila do Noturno (intake_items/{sourceCode}),
  // sempre do servidor: o cache pode não ter o item e "ausente" viraria
  // "resolvido sem medida" pela abertura inteira. Candidatos novos que chegam
  // com o diálogo aberto são buscados sem reler os resolvidos; fechar descarta
  // a sessão e reabrir lê tudo de novo.
  useEffect(() => {
    if (!open || !productsReady || intakeError) return;
    const codes = candidateCodes.filter(
      (c) => !resolvedRef.current.has(c) && !inFlightRef.current.has(c)
    );
    if (codes.length === 0) return;

    const gen = sessionGenRef.current;
    codes.forEach((c) => inFlightRef.current.add(c));

    (async () => {
      const out: Record<string, IntakeBalloonSource> = {};
      try {
        for (let i = 0; i < codes.length; i += IN_LIMIT) {
          const snap = await getDocsFromServer(
            query(collection(db, "intake_items"), where(documentId(), "in", codes.slice(i, i + IN_LIMIT)))
          );
          if (sessionGenRef.current !== gen) return;
          snap.forEach((d) => {
            const data = d.data() as Partial<IntakeItem>;
            if (typeof data.name === "string") {
              out[d.id] = { name: data.name, family: data.family ?? null };
            }
          });
        }
      } catch (err) {
        console.error(err);
        if (sessionGenRef.current !== gen) return;
        codes.forEach((c) => inFlightRef.current.delete(c));
        // Leitura parcial não vira plano nem marca códigos como resolvidos (revisão do #603).
        setIntakeError(true);
        return;
      }
      if (sessionGenRef.current !== gen) return;
      codes.forEach((c) => {
        inFlightRef.current.delete(c);
        resolvedRef.current.add(c);
      });
      if (Object.keys(out).length > 0) {
        setIntake((prev) => ({ ...prev, ...out }));
      }
      setResolvedCodes((prev) => {
        const next = new Set(prev);
        codes.forEach((c) => next.add(c));
        return next;
      });
    })();
  }, [open, productsReady, intakeError, candidateCodes]);

  const chosen = blocked || isLoading ? [] : plan.filter((r) => balloonSizeRowChecked(r, approvals[r.id]));
  const ambiguousCount = plan.filter((r) => r.ambiguous).length;
  const safeCount = plan.length - ambiguousCount;

  const apply = async () => {
    if (saving || blocked || isLoading || chosen.length === 0) return;
    // Congela o que foi confirmado; cada linha ainda é conferida contra o
    // plano ao vivo antes da transação e relida dentro dela.
    const targets = [...chosen];
    const gen = sessionGenRef.current;
    setSaving(true);
    setProgress({ done: 0, total: targets.length });

    let applied = 0;
    let skipped = 0;
    let failed = 0;
    let interrupted = 0;
    const intakeUpdates: Array<{ sourceCode: string; liveIntake: IntakeBalloonSource | null }> = [];
    const skippedKeys: Array<[string, string]> = [];

    try {
      for (let i = 0; i < targets.length; i += 1) {
        const row = targets[i];
        if (sessionGenRef.current !== gen) break;
        if (!productsReadyRef.current) {
          // Lista de produtos deixou de estar confirmada (erro ou só cache).
          interrupted += 1;
        } else if (!balloonSizePendingStillValid(row, livePlanRef.current, approvalsRef.current)) {
          skipped += 1;
          skippedKeys.push([row.id, balloonSizeRowKey(row)]);
        } else {
          try {
            const result = await runTransaction(db, async (tx) => {
              const productRef = doc(db, "products", row.id);
              const intakeRef = doc(db, "intake_items", row.sourceCode);
              const [productSnap, intakeSnap] = await Promise.all([
                tx.get(productRef),
                tx.get(intakeRef),
              ]);
              const liveProduct = productSnap.exists()
                ? ({ ...(productSnap.data() as Omit<Product, "id">), id: productSnap.id } as Product)
                : null;
              const intakeData = intakeSnap.exists()
                ? (intakeSnap.data() as Partial<IntakeItem>)
                : null;
              const liveIntake: IntakeBalloonSource | null =
                intakeData != null && typeof intakeData.name === "string"
                  ? { name: intakeData.name, family: intakeData.family ?? null }
                  : null;
              // Revalida aqui, depois das leituras e logo antes do update: o
              // plano/aprovação podem ter mudado enquanto a transação lia (e a
              // cada nova tentativa dela). A conferência de antes do laço só
              // evita abrir transação à toa (revisão cruzada do #603).
              if (!productsReadyRef.current) {
                return { decision: "interrupted" as const, liveIntake };
              }
              if (!balloonSizePendingStillValid(row, livePlanRef.current, approvalsRef.current)) {
                return { decision: "skip" as const, liveIntake };
              }
              const decision = balloonSizeWriteDecision(row, liveProduct, liveIntake);
              if (decision === "write") {
                tx.update(productRef, { balloonSizeLabel: row.sizeLabel });
              }
              return { decision, liveIntake };
            });

            if (result.decision === "write") {
              applied += 1;
            } else if (result.decision === "interrupted") {
              interrupted += 1;
            } else {
              skipped += 1;
              skippedKeys.push([row.id, balloonSizeRowKey(row)]);
              intakeUpdates.push({ sourceCode: row.sourceCode, liveIntake: result.liveIntake });
            }
          } catch (err) {
            console.error(err);
            failed += 1;
          }
        }
        if (sessionGenRef.current === gen) setProgress({ done: i + 1, total: targets.length });
      }

      if (sessionGenRef.current === gen && skippedKeys.length > 0) {
        // Linha pulada volta desmarcada: a pessoa confere de novo antes de gravar.
        setApprovals((prev) => ({
          ...prev,
          ...Object.fromEntries(skippedKeys.map(([id, key]) => [id, { key, value: false }])),
        }));
      }
      if (sessionGenRef.current === gen && intakeUpdates.length > 0) {
        setIntake((prev) => {
          const next = { ...prev };
          for (const { sourceCode, liveIntake } of intakeUpdates) {
            if (liveIntake != null) next[sourceCode] = liveIntake;
            else delete next[sourceCode];
          }
          return next;
        });
      }

      if (skipped === 0 && failed === 0 && interrupted === 0) {
        toast.success(
          applied === 1 ? "1 balão com tamanho na ficha." : `${applied} balões com tamanho na ficha.`
        );
        if (sessionGenRef.current === gen) closeDialog();
        return;
      }

      const parts: string[] = [];
      if (applied > 0) {
        parts.push(applied === 1 ? "1 gravado" : `${applied} gravados`);
      }
      if (skipped > 0) {
        parts.push(
          skipped === 1
            ? "1 pulado porque mudou desde a conferência"
            : `${skipped} pulados porque mudaram desde a conferência`
        );
      }
      if (failed > 0) {
        parts.push(failed === 1 ? "1 não gravado por erro" : `${failed} não gravados por erro`);
      }
      if (interrupted > 0) {
        parts.push(
          interrupted === 1
            ? "1 não gravado porque a lista de produtos não estava confirmada"
            : `${interrupted} não gravados porque a lista de produtos não estava confirmada`
        );
      }
      const detail = `${parts.join("; ")}.`;
      const msg = applied === 0 ? `Nenhum balão gravado: ${detail}` : `Gravação parcial: ${detail}`;
      if (failed > 0 || interrupted > 0) {
        toast.error(msg);
      } else {
        toast.warning(msg);
      }
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <>
      <Button
        variant="outline"
        className="h-11 w-full gap-2 md:w-auto"
        onClick={() => handleOpenChange(true)}
      >
        <Ruler size={16} aria-hidden="true" /> Tamanho dos publicados
      </Button>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="overflow-y-auto sm:max-h-[90dvh] overscroll-contain sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tamanho dos balões já publicados</DialogTitle>
            <DialogDescription>
              A medida vem do nome original no Noturno e aparece como &quot;Tamanho&quot; na ficha do produto.
              O nome do produto não muda. Nada é gravado antes de você confirmar.
              {!blocked && !isLoading && ambiguousCount > 0 &&
                (ambiguousCount === 1
                  ? " 1 item precisa de conferência e vem desmarcado."
                  : ` ${ambiguousCount} itens precisam de conferência e vêm desmarcados.`)}
            </DialogDescription>
          </DialogHeader>
          {productsError ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="alert">
              Não consegui carregar a lista de produtos publicados. Recarregue a página para tentar de novo; sem a
              lista confirmada, nada é gravado.
            </p>
          ) : intakeError ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="alert">
              Não consegui ler todos os nomes no Noturno. Feche e abra de novo para tentar outra vez; com a leitura
              pela metade, a lista sairia incompleta.
            </p>
          ) : isLoading ? (
            <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
              <Loader2 size={16} className="animate-spin" />
              {!productsReady ? "Conferindo a lista de produtos com o servidor…" : "Lendo os nomes no Noturno…"}
            </p>
          ) : plan.length === 0 ? (
            <p className="text-sm text-slate-600">
              Nenhum balão para completar: os publicados já têm tamanho ou o nome no Noturno não traz uma medida
              reconhecida com segurança.
            </p>
          ) : (
            <div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  className="h-11"
                  disabled={saving || safeCount === 0}
                  onClick={() =>
                    setApprovals((prev) => ({
                      ...prev,
                      ...Object.fromEntries(
                        plan
                          .filter((r) => !r.ambiguous)
                          .map((r) => [r.id, { key: balloonSizeRowKey(r), value: true }])
                      ),
                    }))
                  }
                >
                  Marcar os seguros
                </Button>
                <Button
                  variant="ghost"
                  className="h-11"
                  disabled={saving}
                  onClick={() =>
                    setApprovals((prev) => ({
                      ...prev,
                      ...Object.fromEntries(
                        plan.map((r) => [r.id, { key: balloonSizeRowKey(r), value: false }])
                      ),
                    }))
                  }
                >
                  Desmarcar todos
                </Button>
              </div>
              <ul className="divide-y rounded-lg border text-sm">
                {plan.map((r) => {
                  const approval = approvals[r.id];
                  return (
                    <li key={r.id} className={r.ambiguous ? "bg-amber-50/50" : undefined}>
                      <label className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2">
                        <input
                          type="checkbox"
                          className="mt-1 size-5 shrink-0 accent-brand-secondary"
                          checked={balloonSizeRowChecked(r, approval)}
                          disabled={saving}
                          onChange={(e) => {
                            const value = e.target.checked;
                            setApprovals((prev) => ({
                              ...prev,
                              [r.id]: { key: balloonSizeRowKey(r), value },
                            }));
                          }}
                        />
                        <span className="min-w-0">
                          <span className="block font-medium text-slate-900">{r.name}</span>
                          <span className="block text-xs text-slate-600">Noturno: {r.sourceName}</span>
                          <span className="flex flex-wrap items-center gap-1 text-slate-700">
                            Tamanho: <span className="text-slate-500">sem medida</span>
                            <ArrowRight size={12} aria-hidden="true" />
                            <span className="sr-only">vira</span>
                            <span className="font-semibold text-slate-900">{r.sizeLabel}</span>
                          </span>
                          {balloonSizeApprovalStale(r, approval) && (
                            <span className="mt-1 block text-xs font-semibold text-amber-900">
                              A proposta mudou desde que você conferiu: confira e marque de novo.
                            </span>
                          )}
                          {r.ambiguous && (
                            <span className="mt-1 block text-xs font-semibold text-amber-900">
                              Confira antes de gravar: {r.ambiguityReason ?? "medida ambígua"}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              className="h-11"
              disabled={saving}
              onClick={() => handleOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              className="h-11 gap-2"
              disabled={saving || blocked || isLoading || chosen.length === 0}
              aria-busy={saving}
              onClick={apply}
            >
              {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {saving && progress != null
                ? `Gravando ${progress.done} de ${progress.total}…`
                : `Aplicar em ${chosen.length} ${chosen.length === 1 ? "balão" : "balões"}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
