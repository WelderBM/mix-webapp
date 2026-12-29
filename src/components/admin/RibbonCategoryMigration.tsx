"use client";

import { useMemo, useState } from "react";
import { collection, doc, getDocs, query, updateDoc, where, writeBatch } from "firebase/firestore";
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
import type { CategorySubcategory } from "@/types/category";
import { RIBBON_CATEGORY } from "@/lib/ribbonSubcategory";
import { ribbonCategoryPlan, ribbonCategorySubcategories } from "@/lib/ribbonCategoryMigration";

// Padronizar a categoria das fitas já publicadas (#453): mostra antes → depois
// e só grava ao confirmar. Some quando não há nada para mudar.

const BATCH = 400;

export function RibbonCategoryMigration({ products }: { products: Product[] }) {
  const plan = useMemo(() => ribbonCategoryPlan(products), [products]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const groups = useMemo(() => {
    const m = new Map<string, typeof plan>();
    for (const mv of plan) m.set(mv.to.subcategory, [...(m.get(mv.to.subcategory) ?? []), mv]);
    return [...m.entries()];
  }, [plan]);
  const unmatched = plan.filter((m) => !m.matched).length;

  if (plan.length === 0) return null;

  const apply = async () => {
    setSaving(true);
    try {
      const catSnap = await getDocs(query(collection(db, "categories"), where("name", "==", RIBBON_CATEGORY)));
      const catDoc = catSnap.docs[0];
      if (!catDoc) {
        toast.error(`A categoria "${RIBBON_CATEGORY}" não existe. Crie em Categorias e tente de novo.`);
        return;
      }
      // O doc da categoria vai PRIMEIRO (revisão do #466): é idempotente, e
      // se um lote de produtos falhar depois, o plano continua aparecendo
      // para repetir. Na ordem inversa, uma falha aqui deixaria os produtos
      // movidos sem as subcategorias no menu e o botão já sumido.
      const subs = ribbonCategorySubcategories(
        { subcategories: (catDoc.data().subcategories ?? []) as CategorySubcategory[] },
        [...new Set(plan.map((m) => m.to.subcategory))]
      );
      await updateDoc(catDoc.ref, { subcategories: subs });
      for (let i = 0; i < plan.length; i += BATCH) {
        const batch = writeBatch(db);
        for (const mv of plan.slice(i, i + BATCH)) {
          batch.update(doc(db, "products", mv.id), {
            category: mv.to.category,
            subcategory: mv.to.subcategory,
          });
        }
        await batch.commit();
      }
      toast.success(`${plan.length} fitas em "${RIBBON_CATEGORY}".`);
      setOpen(false);
    } catch (err) {
      console.error(err);
      toast.error("Não consegui gravar tudo. Abra de novo: o que já mudou não aparece mais na lista.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant="outline" className="h-11 w-full gap-2 md:w-auto" onClick={() => setOpen(true)}>
        Padronizar categoria ({plan.length})
      </Button>
      <Dialog open={open} onOpenChange={(v) => !saving && setOpen(v)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Padronizar categoria das fitas</DialogTitle>
            <DialogDescription>
              {plan.length} fitas vão para &quot;{RIBBON_CATEGORY}&quot;, separadas por acabamento. Nada é
              gravado antes de você confirmar.
              {unmatched > 0 && ` ${unmatched} sem regra conhecida ficaram em "Decorada": confira.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {groups.map(([sub, moves]) => (
              <details key={sub} className="rounded-lg border border-slate-200">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between px-3 font-semibold text-slate-800">
                  {sub}
                  <span className="text-sm font-normal text-slate-600">{moves.length}</span>
                </summary>
                <ul className="divide-y border-t text-sm">
                  {moves.map((mv) => (
                    <li key={mv.id} className="px-3 py-2">
                      <p className="font-medium text-slate-800">
                        {mv.name}
                        {!mv.matched && <span className="ml-2 text-xs font-semibold text-amber-800">conferir</span>}
                      </p>
                      <p className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
                        {mv.from.category ?? "—"} › {mv.from.subcategory ?? "—"}
                        <ArrowRight size={12} aria-label="vai para" />
                        {mv.to.category} › {mv.to.subcategory}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" className="h-11" disabled={saving} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button className="h-11 gap-2" disabled={saving} onClick={apply}>
              {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {saving ? `Aplicando em ${plan.length} fitas…` : `Aplicar em ${plan.length} fitas`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
