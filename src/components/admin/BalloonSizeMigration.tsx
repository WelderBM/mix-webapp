"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { collection, doc, documentId, getDocs, query, where, writeBatch } from "firebase/firestore";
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
import { balloonSizePlan, needsBalloonSize, type IntakeBalloonSource } from "@/lib/balloonSizePlan";

// Tamanho dos balões já publicados sem medida (#455): prévia antes → depois,
// tirada do nome original no Noturno. Só grava `balloonSizeLabel` dos marcados;
// nome, preço e estoque ficam como estão.

const IN_LIMIT = 30;
const BATCH = 400;

export function BalloonSizeMigration({ products }: { products: Product[] }) {
  const [open, setOpen] = useState(false);
  const [intake, setIntake] = useState<Record<string, IntakeBalloonSource> | null>(null);
  // Leitura incompleta: a prévia sairia parcial. Bloqueia o "Aplicar" (lição do #468).
  const [intakeError, setIntakeError] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  // Códigos já buscados nesta abertura: produto que chega depois (snapshot
  // atrasado) é buscado sem reler os anteriores (revisão cruzada do #603).
  const attempted = useRef<Set<string>>(new Set());

  const candidates = useMemo(() => products.filter(needsBalloonSize), [products]);
  const plan = useMemo(() => (intake ? balloonSizePlan(candidates, intake) : []), [candidates, intake]);

  // Nome e família de cada candidato pela fila do Noturno (intake_items/{sourceCode}).
  // Fechar descarta a leitura: reabrir lê de novo, já sem o que foi gravado.
  useEffect(() => {
    if (!open) {
      attempted.current = new Set();
      if (intake != null || intakeError) {
        setIntake(null);
        setIntakeError(false);
      }
      return;
    }
    if (intakeError) return;
    const codes = [...new Set(candidates.map((p) => p.sourceCode as string))].filter(
      (c) => !attempted.current.has(c)
    );
    if (codes.length === 0) {
      if (intake == null) setIntake({});
      return;
    }
    codes.forEach((c) => attempted.current.add(c));
    let alive = true;
    (async () => {
      const out: Record<string, IntakeBalloonSource> = {};
      try {
        for (let i = 0; i < codes.length; i += IN_LIMIT) {
          const snap = await getDocs(
            query(collection(db, "intake_items"), where(documentId(), "in", codes.slice(i, i + IN_LIMIT)))
          );
          snap.forEach((d) => {
            const data = d.data() as Partial<IntakeItem>;
            if (typeof data.name === "string") out[d.id] = { name: data.name, family: data.family ?? null };
          });
        }
      } catch (err) {
        console.error(err);
        if (alive) {
          // Leitura parcial não vira plano nem contador (revisão do #603).
          setIntake({});
          setIntakeError(true);
        }
        return;
      }
      if (alive) setIntake((prev) => ({ ...(prev ?? {}), ...out }));
    })();
    return () => {
      alive = false;
    };
  }, [open, intake, intakeError, candidates]);

  // Padrão: tudo marcado, mas atualização ao vivo de `products` não remarca
  // o que a pessoa desmarcou (revisão cruzada do #603).
  useEffect(() => {
    if (intake == null) return;
    setChecked((prev) => Object.fromEntries(plan.map((r) => [r.id, prev[r.id] ?? true])));
  }, [intake, plan]);

  const chosen = intakeError ? [] : plan.filter((r) => checked[r.id] === true);

  const apply = async () => {
    setSaving(true);
    try {
      for (let i = 0; i < chosen.length; i += BATCH) {
        const batch = writeBatch(db);
        for (const r of chosen.slice(i, i + BATCH)) {
          batch.update(doc(db, "products", r.id), { balloonSizeLabel: r.sizeLabel });
        }
        await batch.commit();
      }
      toast.success(
        chosen.length === 1 ? "1 balão com tamanho na ficha." : `${chosen.length} balões com tamanho na ficha.`
      );
      setOpen(false);
    } catch (err) {
      console.error(err);
      toast.error("Não consegui gravar tudo. Abra de novo: o que já foi gravado não aparece mais.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant="outline" className="h-11 w-full gap-2 md:w-auto" onClick={() => setOpen(true)}>
        <Ruler size={16} aria-hidden="true" /> Tamanho dos publicados
      </Button>
      <Dialog open={open} onOpenChange={(v) => !saving && setOpen(v)}>
        <DialogContent className="overflow-y-auto sm:max-h-[90dvh] overscroll-contain sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tamanho dos balões já publicados</DialogTitle>
            <DialogDescription>
              A medida vem do nome original no Noturno e aparece como &quot;Tamanho&quot; na ficha do produto.
              O nome do produto não muda. Nada é gravado antes de você confirmar.
            </DialogDescription>
          </DialogHeader>
          {intake == null ? (
            <p className="flex items-center gap-2 text-sm text-slate-600" role="status">
              <Loader2 size={16} className="animate-spin" /> Lendo os nomes no Noturno…
            </p>
          ) : intakeError ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="alert">
              Não consegui ler todos os nomes no Noturno. Feche e abra de novo para tentar outra vez; com a leitura
              pela metade, a lista sairia incompleta.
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
                  disabled={saving}
                  onClick={() => setChecked(Object.fromEntries(plan.map((r) => [r.id, true])))}
                >
                  Marcar todos
                </Button>
                <Button variant="ghost" className="h-11" disabled={saving} onClick={() => setChecked({})}>
                  Desmarcar todos
                </Button>
              </div>
              <ul className="divide-y rounded-lg border text-sm">
                {plan.map((r) => (
                  <li key={r.id}>
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2">
                      <input
                        type="checkbox"
                        className="mt-1 size-5 shrink-0 accent-purple-700"
                        checked={checked[r.id] === true}
                        disabled={saving}
                        onChange={(e) => setChecked((c) => ({ ...c, [r.id]: e.target.checked }))}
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
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" className="h-11" disabled={saving} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button className="h-11 gap-2" disabled={saving || intakeError || chosen.length === 0} onClick={apply}>
              {saving && <Loader2 size={16} className="animate-spin" />}
              Aplicar em {chosen.length} {chosen.length === 1 ? "balão" : "balões"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
