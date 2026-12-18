"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, doc, documentId, getDocs, query, where, writeBatch } from "firebase/firestore";
import { ArrowRight, Loader2 } from "lucide-react";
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
import { brandForProduct } from "@/lib/intake/publish";
import { ribbonNamePlan } from "@/lib/ribbonNamePlan";

// Nome e marca das fitas já publicadas (#455 fatia 1 / #449): prévia antes →
// depois, cada linha com caixa de seleção. Nome que parece editado à mão vem
// desmarcado. Só grava o que estiver marcado.

const IN_LIMIT = 30;
const BATCH = 400;

export function RibbonNameMigration({ products }: { products: Product[] }) {
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<Record<string, string | undefined> | null>(null);
  // Leitura das marcas incompleta: aplicar gravaria desempates errados que a
  // próxima rodada trocaria (revisão do #468). Bloqueia o "Aplicar".
  const [brandsError, setBrandsError] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  const ribbons = useMemo(() => products.filter((p) => p.type === "RIBBON"), [products]);
  const plan = useMemo(() => ribbonNamePlan(ribbons, brands ?? {}), [ribbons, brands]);

  // Marca de cada fita pela fila do Noturno (intake_items/{sourceCode}).
  useEffect(() => {
    if (!open) {
      if (brandsError) {
        setBrandsError(false);
        setBrands(null);
      }
      return;
    }
    if (brands) return;
    let alive = true;
    (async () => {
      const codes = [...new Set(ribbons.map((p) => p.sourceCode).filter(Boolean) as string[])];
      const out: Record<string, string | undefined> = {};
      try {
        for (let i = 0; i < codes.length; i += IN_LIMIT) {
          const snap = await getDocs(
            query(collection(db, "intake_items"), where(documentId(), "in", codes.slice(i, i + IN_LIMIT)))
          );
          snap.forEach((d) => {
            out[d.id] = brandForProduct(d.data() as IntakeItem);
          });
        }
      } catch (err) {
        console.error(err);
        if (alive) setBrandsError(true);
      }
      if (alive) setBrands(out);
    })();
    return () => {
      alive = false;
    };
  }, [open, brands, brandsError, ribbons]);

  // Padrão: marca tudo que não parece editado à mão.
  useEffect(() => {
    if (!brands) return;
    setChecked(Object.fromEntries(plan.map((m) => [m.id, !m.manual])));
  }, [brands, plan]);

  const chosen = plan.filter((m) => checked[m.id]);
  const manualCount = plan.filter((m) => m.manual).length;

  const apply = async () => {
    setSaving(true);
    try {
      for (let i = 0; i < chosen.length; i += BATCH) {
        const batch = writeBatch(db);
        for (const m of chosen.slice(i, i + BATCH)) {
          batch.update(doc(db, "products", m.id), {
            name: m.to.name,
            ...(m.to.brand ? { brand: m.to.brand } : {}),
          });
        }
        await batch.commit();
      }
      toast.success(`${chosen.length} fitas com nome novo.`);
      setOpen(false);
    } catch (err) {
      console.error(err);
      toast.error("Não consegui gravar tudo. Abra de novo: o que já mudou não aparece mais.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant="outline" className="h-11 w-full gap-2 md:w-auto" onClick={() => setOpen(true)}>
        Padronizar nomes
      </Button>
      <Dialog open={open} onOpenChange={(v) => !saving && setOpen(v)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Padronizar nome e marca das fitas</DialogTitle>
            <DialogDescription>
              Modelo: &quot;Fita {"{Modelo} {Cor} {Largura} × {Comprimento}"}&quot;. A marca vem do Noturno.
              Nada é gravado antes de você confirmar.
              {manualCount > 0 && ` ${manualCount} nomes parecem editados à mão e vêm desmarcados.`}
            </DialogDescription>
          </DialogHeader>
          {!brands ? (
            <p className="flex items-center gap-2 text-sm text-slate-600">
              <Loader2 size={16} className="animate-spin" /> Lendo as marcas no Noturno…
            </p>
          ) : brandsError ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="alert">
              Não consegui ler as marcas no Noturno. Feche e abra de novo para tentar outra vez; sem as
              marcas, os nomes repetidos sairiam desempatados errado.
            </p>
          ) : plan.length === 0 ? (
            <p className="text-sm text-slate-600">Todas as fitas já estão no padrão.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  className="h-11"
                  onClick={() => setChecked(Object.fromEntries(plan.map((m) => [m.id, true])))}
                >
                  Marcar todas
                </Button>
                <Button variant="ghost" className="h-11" onClick={() => setChecked({})}>
                  Desmarcar todas
                </Button>
              </div>
              <ul className="divide-y rounded-lg border text-sm">
                {plan.map((m) => (
                  <li key={m.id}>
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2">
                      <input
                        type="checkbox"
                        className="mt-1 size-5 shrink-0 accent-purple-700"
                        checked={checked[m.id] === true}
                        onChange={(e) => setChecked((c) => ({ ...c, [m.id]: e.target.checked }))}
                      />
                      <span className="min-w-0">
                        <span className="block text-slate-600 line-through decoration-slate-400">{m.from.name}</span>
                        <span className="flex flex-wrap items-center gap-1 font-medium text-slate-900">
                          <ArrowRight size={12} aria-hidden="true" />
                          <span className="sr-only">vira</span>
                          {m.to.name}
                          {m.to.brand && m.to.brand !== m.from.brand && (
                            <span className="text-xs font-normal text-slate-600">· marca {m.to.brand}</span>
                          )}
                        </span>
                        {m.manual && <span className="text-xs font-semibold text-amber-800">editado à mão?</span>}
                        {m.tieBreak && (
                          <span className="block text-xs text-slate-600">
                            Nome repetido: desempatado pela {m.tieBreak}.
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" className="h-11" disabled={saving} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button className="h-11 gap-2" disabled={saving || brandsError || chosen.length === 0} onClick={apply}>
              {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {saving ? `Aplicando em ${chosen.length} fitas…` : `Aplicar em ${chosen.length} fitas`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
