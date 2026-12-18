"use client";

import { useState } from "react";
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  query,
  where,
  limit,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { toast } from "sonner";
import { Category, CategorySubcategory } from "@/types/category";
import { Product } from "@/types/product";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ChevronDown,
  ChevronRight,
  Pencil,
  Trash2,
  Plus,
  Check,
  X,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { uniqueSlug } from "@/lib/migrateCategories";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface CategoryManagerProps {
  categories: Category[];
  // Opcional: sem produtos (ex: chamadas antigas do componente que ainda não
  // foram atualizadas) os nudges abaixo simplesmente não aparecem, em vez de
  // quebrar a tela — mas todo chamador atual (ProductsTab) já passa.
  products?: Product[];
}

// Categoria com produtos "de menos" pra fazer sentido subdividir por
// subcategoria — referência da issue #69 (cartilha em
// docs/PADRONIZACAO-CATALOGO.md): a partir de ~6 produtos numa categoria sem
// nenhuma subcategoria já vale a pena considerar dividir.
const MANY_PRODUCTS_THRESHOLD = 6;

// Reaproveitado tanto dentro do wizard de produto (passo "Categoria", atrás
// do botão "Gerenciar") quanto no card de Configurações — mesmo componente,
// os dois pontos do addendum do plano, em vez de duas UIs separadas.

export function CategoryManager({
  categories,
  products = [],
}: CategoryManagerProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(
    null
  );
  const [renameValue, setRenameValue] = useState("");
  const [addingSubFor, setAddingSubFor] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState("");
  const [renamingSub, setRenamingSub] = useState<{
    categoryId: string;
    subId: string;
  } | null>(null);
  const [renameSubValue, setRenameSubValue] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(
    null
  );
  const [subToDelete, setSubToDelete] = useState<{
    category: Category;
    sub: CategorySubcategory;
  } | null>(null);

  const sorted = [...categories].sort((a, b) => a.order - b.order);

  const productCountByCategory = products.reduce<Record<string, number>>(
    (acc, p) => {
      if (!p.category) return acc;
      acc[p.category] = (acc[p.category] || 0) + 1;
      return acc;
    },
    {}
  );

  const handleAddCategory = async () => {
    const name = newCategoryName.trim();
    if (!name) return;
    const id = uniqueSlug(
      name,
      categories.map((c) => c.id)
    );
    setBusyId(id);
    try {
      const category: Category = {
        id,
        name,
        order: categories.length,
        active: true,
        subcategories: [],
      };
      await setDoc(doc(db, "categories", id), category);
      toast.success(`Categoria "${name}" criada.`);
      setNewCategoryName("");
      setAddingCategory(false);
    } catch {
      toast.error("Erro ao criar categoria.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameCategory = async (category: Category) => {
    const name = renameValue.trim();
    if (!name || name === category.name) {
      setRenamingCategoryId(null);
      return;
    }
    setBusyId(category.id);
    try {
      await setDoc(doc(db, "categories", category.id), { name }, { merge: true });
      toast.success(
        "Categoria renomeada. Produtos que já usavam o nome antigo continuam com o nome antigo até serem editados."
      );
      setRenamingCategoryId(null);
    } catch {
      toast.error("Erro ao renomear categoria.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCategory = async (category: Category) => {
    setCategoryToDelete(null);
    setBusyId(category.id);
    try {
      const inUse = await getDocs(
        query(
          collection(db, "products"),
          where("category", "==", category.name),
          limit(1)
        )
      );
      if (!inUse.empty) {
        toast.error(
          `Existem produtos usando "${category.name}" — não é possível apagar.`
        );
        return;
      }
      await deleteDoc(doc(db, "categories", category.id));
      toast.success("Categoria apagada.");
    } catch {
      toast.error("Erro ao apagar categoria.");
    } finally {
      setBusyId(null);
    }
  };

  const handleAddSubcategory = async (category: Category) => {
    const name = newSubName.trim();
    if (!name) return;
    const id = uniqueSlug(
      name,
      category.subcategories.map((s) => s.id)
    );
    setBusyId(category.id);
    try {
      const sub: CategorySubcategory = {
        id,
        name,
        order: category.subcategories.length,
      };
      await setDoc(
        doc(db, "categories", category.id),
        { subcategories: [...category.subcategories, sub] },
        { merge: true }
      );
      toast.success(`Subcategoria "${name}" criada.`);
      setNewSubName("");
      setAddingSubFor(null);
    } catch {
      toast.error("Erro ao criar subcategoria.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameSubcategory = async (
    category: Category,
    sub: CategorySubcategory
  ) => {
    const name = renameSubValue.trim();
    if (!name || name === sub.name) {
      setRenamingSub(null);
      return;
    }
    setBusyId(category.id);
    try {
      const updated = category.subcategories.map((s) =>
        s.id === sub.id ? { ...s, name } : s
      );
      await setDoc(
        doc(db, "categories", category.id),
        { subcategories: updated },
        { merge: true }
      );
      toast.success("Subcategoria renomeada.");
      setRenamingSub(null);
    } catch {
      toast.error("Erro ao renomear subcategoria.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteSubcategory = async (
    category: Category,
    sub: CategorySubcategory
  ) => {
    setSubToDelete(null);
    setBusyId(category.id);
    try {
      const inUse = await getDocs(
        query(
          collection(db, "products"),
          where("category", "==", category.name),
          where("subcategory", "==", sub.name),
          limit(1)
        )
      );
      if (!inUse.empty) {
        toast.error(
          `Existem produtos usando "${sub.name}" — não é possível apagar.`
        );
        return;
      }
      const updated = category.subcategories.filter((s) => s.id !== sub.id);
      await setDoc(
        doc(db, "categories", category.id),
        { subcategories: updated },
        { merge: true }
      );
      toast.success("Subcategoria apagada.");
    } catch {
      toast.error("Erro ao apagar subcategoria.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-2">
      {sorted.map((category) => {
        const productCount = productCountByCategory[category.name] || 0;
        const isEmpty = products.length > 0 && productCount === 0;
        const needsSplit =
          productCount >= MANY_PRODUCTS_THRESHOLD &&
          category.subcategories.length === 0;
        return (
        <div key={category.id} className="border rounded-lg bg-white">
          <div className="flex items-center gap-1 p-2">
            <button
              aria-expanded={expandedId === category.id}
              aria-label={
                expandedId === category.id
                  ? `Esconder subcategorias de ${category.name}`
                  : `Mostrar subcategorias de ${category.name}`
              }
              type="button"
              onClick={() =>
                setExpandedId((id) => (id === category.id ? null : category.id))
              }
              className="p-1 text-slate-400 hover:text-slate-600 shrink-0"
            >
              {expandedId === category.id ? (
                <ChevronDown size={16} />
              ) : (
                <ChevronRight size={16} />
              )}
            </button>

            {renamingCategoryId === category.id ? (
              <>
                <Input
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  className="h-8 flex-1"
                  autoFocus
                />
                <Button
                  aria-label={`Salvar novo nome da categoria ${category.name}`}
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => handleRenameCategory(category)}
                >
                  <Check size={14} className="text-green-600" />
                </Button>
                <Button
                  aria-label={`Cancelar renomear a categoria ${category.name}`}
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => setRenamingCategoryId(null)}
                >
                  <X size={14} />
                </Button>
              </>
            ) : (
              <>
                <span className="flex-1 text-sm font-medium text-slate-700 min-w-0 truncate">
                  {category.name}
                  {category.subcategories.length > 0 && (
                    <span className="ml-2 text-xs text-slate-400">
                      ({category.subcategories.length} subcategoria
                      {category.subcategories.length > 1 ? "s" : ""})
                    </span>
                  )}
                  {products.length > 0 && (
                    <span className="ml-2 text-xs text-slate-400">
                      ({productCount} produto{productCount !== 1 ? "s" : ""})
                    </span>
                  )}
                </span>
                <Button
                  aria-label={`Renomear a categoria ${category.name}`}
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="text-slate-400 hover:text-brand-secondary"
                  disabled={busyId === category.id}
                  onClick={() => {
                    setRenamingCategoryId(category.id);
                    setRenameValue(category.name);
                  }}
                >
                  <Pencil size={14} />
                </Button>
                <Button
                  aria-label={`Apagar a categoria ${category.name}`}
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="text-slate-400 hover:text-red-600"
                  disabled={busyId === category.id}
                  onClick={() => setCategoryToDelete(category)}
                >
                  {busyId === category.id ? (
                    <Loader2 aria-hidden="true" size={14} className="animate-spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                </Button>
              </>
            )}
          </div>

          {(isEmpty || needsSplit) && (
            <div className="border-t px-2 py-1.5 space-y-1">
              {isEmpty && (
                <p className="flex items-center gap-1.5 text-xs text-amber-600">
                  <AlertTriangle size={12} className="shrink-0" />
                  Nenhum produto usa essa categoria hoje. Considere apagar.
                </p>
              )}
              {needsSplit && (
                <p className="flex items-center gap-1.5 text-xs text-amber-600">
                  <AlertTriangle size={12} className="shrink-0" />
                  {productCount} produtos e nenhuma subcategoria. Considere
                  subdividir.
                </p>
              )}
            </div>
          )}

          {expandedId === category.id && (
            <div className="border-t bg-slate-50/70 p-2 pl-8 space-y-1">
              {category.subcategories
                .slice()
                .sort((a, b) => a.order - b.order)
                .map((sub) => (
                  <div key={sub.id} className="flex items-center gap-1">
                    {renamingSub?.categoryId === category.id &&
                    renamingSub.subId === sub.id ? (
                      <>
                        <Input
                          value={renameSubValue}
                          onChange={(e) => setRenameSubValue(e.target.value)}
                          className="h-7 flex-1 text-sm"
                          autoFocus
                        />
                        <Button
                          aria-label={`Salvar novo nome da subcategoria ${sub.name}`}
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          onClick={() =>
                            handleRenameSubcategory(category, sub)
                          }
                        >
                          <Check size={12} className="text-green-600" />
                        </Button>
                        <Button
                          aria-label={`Cancelar renomear a subcategoria ${sub.name}`}
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => setRenamingSub(null)}
                        >
                          <X size={12} />
                        </Button>
                      </>
                    ) : (
                      <>
                        <span className="flex-1 text-sm text-slate-600 min-w-0 truncate">
                          {sub.name}
                        </span>
                        <Button
                          aria-label={`Renomear a subcategoria ${sub.name}`}
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          className="text-slate-400 hover:text-brand-secondary"
                          onClick={() => {
                            setRenamingSub({
                              categoryId: category.id,
                              subId: sub.id,
                            });
                            setRenameSubValue(sub.name);
                          }}
                        >
                          <Pencil size={12} />
                        </Button>
                        <Button
                          aria-label={`Apagar a subcategoria ${sub.name}`}
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          className="text-slate-400 hover:text-red-600"
                          onClick={() => setSubToDelete({ category, sub })}
                        >
                          <Trash2 size={12} />
                        </Button>
                      </>
                    )}
                  </div>
                ))}

              {addingSubFor === category.id ? (
                <div className="flex items-center gap-1 pt-1">
                  <Input
                    value={newSubName}
                    onChange={(e) => setNewSubName(e.target.value)}
                    placeholder="Nome da subcategoria"
                    className="h-7 flex-1 text-sm"
                    autoFocus
                  />
                  <Button
                    aria-label={`Criar a nova subcategoria em ${category.name}`}
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => handleAddSubcategory(category)}
                  >
                    <Check size={12} className="text-green-600" />
                  </Button>
                  <Button
                    aria-label={`Cancelar nova subcategoria em ${category.name}`}
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => setAddingSubFor(null)}
                  >
                    <X size={12} />
                  </Button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAddingSubFor(category.id);
                    setNewSubName("");
                  }}
                  className="text-xs text-brand-secondary font-bold flex items-center gap-1 pt-1"
                >
                  <Plus size={12} /> Nova subcategoria
                </button>
              )}
            </div>
          )}
        </div>
        );
      })}

      {sorted.length === 0 && (
        <p className="text-sm text-slate-400 italic p-2">
          Nenhuma categoria ainda.
        </p>
      )}

      {addingCategory ? (
        <div className="flex items-center gap-1">
          <Input
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            placeholder="Nome da nova categoria"
            className="h-8 flex-1"
            autoFocus
          />
          <Button
            aria-label="Criar a nova categoria"
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={handleAddCategory}
          >
            <Check size={14} className="text-green-600" />
          </Button>
          <Button
            aria-label="Cancelar nova categoria"
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={() => setAddingCategory(false)}
          >
            <X size={14} />
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAddingCategory(true)}
          className="text-xs text-brand-secondary font-bold flex items-center gap-1 p-2"
        >
          <Plus size={14} /> Nova categoria
        </button>
      )}

      <ConfirmDialog
        open={!!categoryToDelete}
        onOpenChange={(open) => !open && setCategoryToDelete(null)}
        title={`Apagar a categoria "${categoryToDelete?.name}"?`}
        confirmLabel="Apagar"
        loading={busyId === categoryToDelete?.id}
        onConfirm={() =>
          categoryToDelete && handleDeleteCategory(categoryToDelete)
        }
      />

      <ConfirmDialog
        open={!!subToDelete}
        onOpenChange={(open) => !open && setSubToDelete(null)}
        title={`Apagar a subcategoria "${subToDelete?.sub.name}"?`}
        confirmLabel="Apagar"
        loading={busyId === subToDelete?.category.id}
        onConfirm={() =>
          subToDelete &&
          handleDeleteSubcategory(subToDelete.category, subToDelete.sub)
        }
      />
    </div>
  );
}
