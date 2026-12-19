"use client";

import { RibbonUsageGallery } from "@/components/admin/RibbonUsageGallery";
import { Dispatch, SetStateAction, useMemo, useState } from "react";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import {
  activePerMeterFor,
  closePerMeterPatch,
  hasSoldFromRoll,
} from "@/lib/ribbonOpenRoll";
import { auth, db } from "@/lib/firebase";
import { deleteProducts } from "@/lib/intake/actions";
import {
  filterSortRibbons,
  nextSort,
  type RibbonSort,
  type RibbonSortKey,
  type RibbonStatusFilter,
} from "@/lib/admin-ribbons";
import { ribbonSections } from "@/lib/ribbon-sections";
import { Product, StoreSettings, getModelSizeIds } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ImageUploadModal } from "@/components/admin/ImageUploadModal";
import { OpenRibbonRollModal } from "@/components/admin/OpenRibbonRollModal";
import { BowMetersInput } from "@/components/admin/BowMetersInput";
import { RibbonLinesFromNoturno } from "@/components/admin/RibbonLinesFromNoturno";
import { RibbonPhotoRefresh } from "@/components/admin/RibbonPhotoRefresh";
import { SafeImage } from "@/components/ui/SafeImage";
import { PRODUCT_TYPE_META } from "@/components/ui/status-badge";
import {
  hasRollPrice,
  hasMeterPrice,
  isPartiallyOpenedRoll,
} from "@/lib/ribbon-pricing";
import {
  Plus,
  Pencil,
  Trash2,
  Package,
  Scissors,
  Grid2X2,
  Settings2,
  ChevronDown,
  Search,
  Ruler,
  Gift,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  Image as ImageIcon,
} from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { toast } from "sonner";
import { RibbonCategoryMigration } from "@/components/admin/RibbonCategoryMigration";
import { RibbonNameMigration } from "@/components/admin/RibbonNameMigration";
import { RIBBON_CATEGORY } from "@/lib/ribbonSubcategory";

// O carrinho já compõe o nome do item como "Laço {modelo}" (ver
// LacoBuilder.tsx). Se o admin também salvar "Laço" dentro do nome do
// modelo, o cliente vê "Laço Laço Bola" duplicado — então o nome do modelo
// deve conter só o formato (ex.: "Bola"), nunca a palavra "Laço".
const LACO_WORD_REGEX = /laço/i;

interface RibbonsTabProps {
  allProducts: Product[];
  settings: StoreSettings;
  setSettings: Dispatch<SetStateAction<StoreSettings>>;
  onEditProduct: (product: Product | null) => void;
}

export function RibbonsTab({
  allProducts,
  settings,
  setSettings,
  onEditProduct,
}: RibbonsTabProps) {
  const [ribbonTab, setRibbonTab] = useState<"edition" | "visual">("visual");
  // "Cadastrar pelo Noturno" (#259).
  const [fromNoturnoOpen, setFromNoturnoOpen] = useState(false);
  const [photoRefreshOpen, setPhotoRefreshOpen] = useState(false);
  const [ribbonSearchTerm, setRibbonSearchTerm] = useState("");
  const [expandedTypes, setExpandedTypes] = useState<Record<string, boolean>>(
    {}
  );
  const [fitaToDelete, setFitaToDelete] = useState<Product | null>(null);
  // "p/ metro" (#413): encerrar (acabou ou sobra que não rende) ou devolver
  // ao rolo fechado (desfaz a abertura; raro).
  const [perMeterAction, setPerMeterAction] = useState<{
    fita: Product;
    kind: "encerrar" | "devolver";
  } | null>(null);
  const [perMeterSaving, setPerMeterSaving] = useState(false);
  const handlePerMeterAction = async () => {
    if (!perMeterAction) return;
    setPerMeterSaving(true);
    try {
      await updateDoc(
        doc(db, "products", perMeterAction.fita.id),
        closePerMeterPatch(
          perMeterAction.fita,
          new Date(),
          perMeterAction.kind === "devolver"
        )
      );
      toast.success(
        perMeterAction.kind === "encerrar"
          ? "Rolo encerrado. Já dá para abrir o próximo."
          : "Abertura desfeita. Lembre de devolver o rolo no Noturno."
      );
      setPerMeterAction(null);
    } catch {
      toast.error("Não foi possível salvar. Tente de novo.");
    } finally {
      setPerMeterSaving(false);
    }
  };
  const [deletingFita, setDeletingFita] = useState(false);
  const [fitaToOpen, setFitaToOpen] = useState<Product | null>(null);
  // Edição (#366): filtro, ordenação e seleção para excluir em lote.
  const [statusFilter, setStatusFilter] = useState<RibbonStatusFilter>("todos");
  const [lineFilter, setLineFilter] = useState("");
  const [sort, setSort] = useState<RibbonSort>({ key: "name", dir: "asc" });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<number | null>(null);
  const [bulkTotal, setBulkTotal] = useState(0);

  const ribbons = useMemo(() => allProducts.filter((p) => p.type === "RIBBON"), [allProducts]);
  const lines = useMemo(() => ribbonSections(ribbons), [ribbons]);
  const activeLine = lines.some((l) => l.key === lineFilter) ? lineFilter : "";
  const tableRows = useMemo(
    () =>
      filterSortRibbons(ribbons, {
        query: ribbonSearchTerm,
        status: statusFilter,
        line: activeLine,
        sort,
      }),
    [ribbons, ribbonSearchTerm, statusFilter, activeLine, sort]
  );
  // Seleção só do que ainda existe (fita apagada em outro aparelho sai).
  const selectedIds = useMemo(
    () => ribbons.filter((p) => selected.has(p.id)).map((p) => p.id),
    [ribbons, selected]
  );
  const visibleIds = useMemo(() => new Set(tableRows.map((p) => p.id)), [tableRows]);
  const hiddenSelected = selectedIds.filter((id) => !visibleIds.has(id)).length;
  const allVisibleSelected =
    tableRows.length > 0 && tableRows.every((p) => selected.has(p.id));
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // "Selecionar as que aparecem": respeita filtro e busca.
  const toggleVisible = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of tableRows) {
        if (allVisibleSelected) next.delete(p.id);
        else next.add(p.id);
      }
      return next;
    });

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const total = selectedIds.length;
    setBulkTotal(total);
    setBulkProgress(0);
    try {
      const { reopened } = await deleteProducts(
        selectedIds,
        auth.currentUser?.email ?? null,
        setBulkProgress
      );
      const what = total === 1 ? "1 fita excluída" : `${total} fitas excluídas`;
      toast.success(
        reopened > 0 ? `${what}. Os itens voltaram para a fila do Noturno.` : `${what}.`
      );
      setSelected(new Set());
      setBulkConfirm(false);
    } catch {
      toast.error("Erro ao excluir. Parte das fitas pode ter saído; confira a lista.");
    } finally {
      setBulkProgress(null);
    }
  };

  const sortHead = (key: RibbonSortKey, label: string) => (
    <button
      type="button"
      onClick={() => setSort((cur) => nextSort(cur, key))}
      className="inline-flex min-h-11 items-center gap-1 uppercase tracking-widest hover:text-slate-900"
      aria-label={`Ordenar por ${label}`}
    >
      {label}
      {sort.key === key &&
        (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
    </button>
  );

  const handleDeleteFita = async () => {
    if (!fitaToDelete) return;
    setDeletingFita(true);
    try {
      const { reopened } = await deleteProducts([fitaToDelete.id], auth.currentUser?.email ?? null);
      toast.success(
        reopened > 0 ? "Fita excluída. Ela voltou para a fila do Noturno." : "Fita excluída"
      );
      setFitaToDelete(null);
    } catch {
      toast.error("Erro ao excluir fita.");
    } finally {
      setDeletingFita(false);
    }
  };

  return (
    <div className="space-y-4">
      <RibbonUsageGallery />
      <div className="bg-white p-6 rounded-xl shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-800">
              Gerenciamento de Fitas
            </h2>
            <p className="text-sm text-slate-500">
              Controle de estoque de rolos e fitas por metro
            </p>
          </div>

          <Button
            variant="outline"
            className="h-11 w-full gap-2 md:w-auto"
            onClick={() => setFromNoturnoOpen(true)}
          >
            <Scissors size={16} /> Cadastrar pelo Noturno
          </Button>
          <RibbonLinesFromNoturno open={fromNoturnoOpen} onOpenChange={setFromNoturnoOpen} />
          <Button
            variant="outline"
            className="h-11 w-full gap-2 md:w-auto"
            onClick={() => setPhotoRefreshOpen(true)}
          >
            <ImageIcon size={16} /> Trocar desenhos por fotos
          </Button>
          <RibbonPhotoRefresh
            open={photoRefreshOpen}
            onOpenChange={setPhotoRefreshOpen}
            products={allProducts}
          />
          <RibbonCategoryMigration products={allProducts} />
          <RibbonNameMigration products={allProducts} />

          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
            <Button
              aria-pressed={ribbonTab === "visual"}
              variant={ribbonTab === "visual" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setRibbonTab("visual")}
              className={cn(
                "rounded-lg px-4 font-bold h-9",
                ribbonTab === "visual"
                  ? "shadow-sm bg-white"
                  : "text-slate-500"
              )}
            >
              <Grid2X2 size={14} className="mr-2" /> Visualização
            </Button>
            <Button
              aria-pressed={ribbonTab === "edition"}
              variant={ribbonTab === "edition" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setRibbonTab("edition")}
              className={cn(
                "rounded-lg px-4 font-bold h-9",
                ribbonTab === "edition"
                  ? "shadow-sm bg-white"
                  : "text-slate-500"
              )}
            >
              <Settings2 size={14} className="mr-2" /> Edição
            </Button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-4 items-center">
          <div className="relative flex-1">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              size={16}
            />
            <Input
              aria-label="Buscar fita por nome"
              placeholder="Buscar fita por nome..."
              value={ribbonSearchTerm}
              onChange={(e) => setRibbonSearchTerm(e.target.value)}
              className="pl-9 bg-slate-50 border-slate-200"
            />
          </div>
          <Button
            onClick={() => {
              onEditProduct({
                id: "",
                name: "",
                category: RIBBON_CATEGORY,
                type: "RIBBON",
                imageUrl: "",
                inStock: true,
                unit: "m",
                ribbonInventory: {
                  status: "FECHADO",
                  remainingMeters: 0,
                  totalRollMeters: 0,
                },
                isAvailableForCustomBow: true,
              } as any);
            }}
            className="bg-primary hover:bg-primary/90 text-white font-bold gap-2"
          >
            <Plus size={18} /> Nova Fita
          </Button>
        </div>

        {ribbonTab === "visual" ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* COLUNA: ROLOS FECHADOS */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="font-bold text-slate-700 flex items-center gap-2 uppercase tracking-wider text-xs">
                  <Package size={14} className="text-blue-500" /> Rolos
                  Fechados
                </h3>
                <Badge variant="outline" className="bg-blue-50">
                  {
                    allProducts.filter(
                      (p) =>
                        p.type === "RIBBON" &&
                        p.ribbonInventory?.status === "FECHADO"
                    ).length
                  }
                </Badge>
              </div>

              <div className="grid max-h-[65vh] grid-cols-1 content-start gap-3 overflow-y-auto overscroll-contain pr-1 lg:h-[65vh]">
                {allProducts
                  .filter(
                    (p) =>
                      p.type === "RIBBON" &&
                      p.ribbonInventory?.status === "FECHADO" &&
                      p.name
                        .toLowerCase()
                        .includes(ribbonSearchTerm.toLowerCase())
                  )
                  .map((fita) => (
                    <div
                      key={fita.id}
                      className="bg-slate-50 p-3 rounded-xl border border-slate-200 shadow-sm"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-y-2 group hover:border-primary/30 transition-all">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 rounded-lg bg-white border overflow-hidden relative shadow-sm shrink-0">
                            <SafeImage
                              src={fita.imageUrl}
                              alt={fita.name}
                              name={fita.name}
                              fill
                              sizes="48px"
                              className="object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-bold text-slate-800 text-sm leading-tight truncate">
                              {fita.name}
                            </h4>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[10px] font-black text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-100">
                                {hasRollPrice(fita)
                                  ? formatCurrency(fita.rollPrice)
                                  : "Preço não configurado"}
                              </span>
                              <span className="text-[10px] text-slate-400 font-bold">
                                {fita.ribbonInventory?.totalRollMeters}m
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {activePerMeterFor(fita.id, allProducts) ? (
                            // Um aberto por vez (#413): o próximo só depois de
                            // encerrar o atual.
                            <span className="rounded-full border border-purple-200 bg-purple-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-tight text-purple-700">
                              Rolo aberto
                            </span>
                          ) : (
                            <Button
                              aria-label={`Abrir rolo de ${fita.name}`}
                              variant="outline"
                              size="sm"
                              onClick={() => setFitaToOpen(fita)}
                              className="h-8 px-3 text-[10px] font-bold uppercase tracking-tight bg-white hover:bg-blue-50 text-blue-600 border-blue-200 rounded-full"
                            >
                              Abrir Rolo
                            </Button>
                          )}
                          <Button
                            aria-label={`Editar ${fita.name}`}
                            variant="ghost"
                            size="icon"
                            onClick={() => onEditProduct(fita)}
                            className="h-8 w-8 text-slate-400 hover:text-primary"
                          >
                            <Pencil size={14} />
                          </Button>
                          <Button
                            aria-expanded={!!expandedTypes[fita.id]}
                            aria-label={
                              expandedTypes[fita.id]
                                ? `Recolher detalhes de ${fita.name}`
                                : `Expandir detalhes de ${fita.name}`
                            }
                            variant="ghost"
                            size="icon"
                            onClick={() =>
                              setExpandedTypes((prev) => ({
                                ...prev,
                                [fita.id]: !prev[fita.id],
                              }))
                            }
                            className={cn(
                              "h-8 w-8 transition-transform",
                              expandedTypes[fita.id] && "rotate-180"
                            )}
                          >
                            <ChevronDown size={14} />
                          </Button>
                        </div>
                      </div>

                      {/* Área Retrátil de Informação */}
                      {expandedTypes[fita.id] && (
                        <div className="mt-3 pt-3 border-t border-slate-200/50 animate-in slide-in-from-top-2 duration-300">
                          <div className="grid grid-cols-2 gap-4">
                            <div className="bg-white p-2 rounded-lg border border-slate-100 shadow-sm">
                              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">
                                Função Técnica (Tipo)
                              </span>
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-blue-50 text-blue-700 border-blue-100 italic"
                              >
                                {PRODUCT_TYPE_META[fita.type]?.label ??
                                  fita.type}
                              </Badge>
                              <p className="text-[9px] text-slate-500 mt-1 leading-tight font-medium">
                                Controle de metragem habilitado.
                              </p>
                            </div>
                            <div className="bg-white p-2 rounded-lg border border-slate-100 shadow-sm">
                              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">
                                Organização (Categoria)
                              </span>
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-purple-50 text-purple-700 border-purple-100 font-bold"
                              >
                                {fita.category}
                              </Badge>
                              <p className="text-[9px] text-slate-500 mt-1 leading-tight font-medium">
                                Localização na vitrine do cliente.
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>

            {/* COLUNA: POR METRO (ABERTOS) */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="font-bold text-slate-700 flex items-center gap-2 uppercase tracking-wider text-xs">
                  <Scissors size={14} className="text-purple-500" />{" "}
                  Fitas Abertas (Metro)
                </h3>
                <Badge variant="outline" className="bg-purple-50">
                  {
                    allProducts.filter(
                      (p) =>
                        p.type === "RIBBON" &&
                        p.ribbonInventory?.status === "ABERTO" &&
                        p.disabled !== true
                    ).length
                  }
                </Badge>
              </div>

              <div className="grid max-h-[65vh] grid-cols-1 content-start gap-3 overflow-y-auto overscroll-contain pr-1 lg:h-[65vh]">
                {allProducts
                  .filter(
                    (p) =>
                      p.type === "RIBBON" &&
                      p.ribbonInventory?.status === "ABERTO" &&
                      p.disabled !== true &&
                      p.name
                        .toLowerCase()
                        .includes(ribbonSearchTerm.toLowerCase())
                  )
                  .map((fita) => (
                    <div
                      key={fita.id}
                      className="bg-white p-3 rounded-xl border border-purple-100 shadow-sm transition-all hover:border-purple-300"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-y-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 rounded-lg bg-slate-50 border overflow-hidden relative shrink-0">
                            <SafeImage
                              src={fita.imageUrl}
                              alt={fita.name}
                              name={fita.name}
                              fill
                              sizes="48px"
                              className="object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-bold text-slate-800 text-sm leading-tight truncate">
                              {fita.name}
                            </h4>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[10px] font-black text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-100 uppercase tracking-widest">
                                {hasMeterPrice(fita)
                                  ? `${formatCurrency(fita.price)}/m`
                                  : "Preço não definido"}
                              </span>
                              <div className="flex items-center gap-1.5 ml-2">
                                <Ruler
                                  size={10}
                                  className="text-slate-400"
                                />
                                <span className="text-[10px] font-bold text-slate-600">
                                  {
                                    fita.ribbonInventory
                                      ?.remainingMeters
                                  }
                                  m /{" "}
                                  {
                                    fita.ribbonInventory
                                      ?.totalRollMeters
                                  }
                                  m
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {fita.openedFromId ? (
                            <>
                              <Button
                                aria-label={`Encerrar rolo de ${fita.name}`}
                                variant="outline"
                                size="sm"
                                onClick={() => setPerMeterAction({ fita, kind: "encerrar" })}
                                className="h-8 px-3 text-[10px] font-bold uppercase tracking-tight bg-white hover:bg-purple-50 text-purple-700 border-purple-200 rounded-full"
                              >
                                Encerrar rolo
                              </Button>
                              <Button
                                aria-label={`Devolver ${fita.name} ao rolo fechado`}
                                variant="ghost"
                                size="sm"
                                onClick={() => setPerMeterAction({ fita, kind: "devolver" })}
                                className="h-8 px-2 text-[10px] font-bold uppercase tracking-tight text-slate-600"
                              >
                                Devolver
                              </Button>
                            </>
                          ) : (
                            <Button
                              aria-label={`Fechar manualmente ${fita.name}`}
                              variant="outline"
                              size="sm"
                              title={
                                isPartiallyOpenedRoll(fita)
                                  ? "Rolo com sobra: \"Fechar Manual\" só reverte uma abertura indevida quando o rolo está intacto. Venda de sobra avulsa ainda não tem fluxo próprio (#66)."
                                  : undefined
                              }
                              onClick={async () => {
                                // #66: "Fechar Manual" com sobra reaplicaria o
                                // rollPrice CHEIO a uma metragem parcial —
                                // cobrando o preço do rolo inteiro por um rolo
                                // que só tem parte dele. Até existir um fluxo
                                // próprio pra vender a sobra avulsa (ou um
                                // modelo de preço parcial), restringimos este
                                // botão a reverter só uma abertura indevida
                                // (rolo ainda intacto).
                                if (isPartiallyOpenedRoll(fita)) {
                                  toast.error(
                                    "Esse rolo já tem sobra vendida — \"Fechar Manual\" cobraria o preço do rolo cheio por uma metragem parcial. Sem fluxo de venda de sobra avulsa ainda (issue #66)."
                                  );
                                  return;
                                }
                                const updated = {
                                  ...fita,
                                  ribbonInventory: {
                                    ...fita.ribbonInventory,
                                    status: "FECHADO",
                                  },
                                };
                                await setDoc(
                                  doc(db, "products", fita.id),
                                  updated
                                );
                                toast.success(
                                  "Fita movida para rolos fechados"
                                );
                              }}
                              className={cn(
                                "h-8 px-3 text-[10px] font-bold uppercase tracking-tight bg-slate-50 hover:bg-slate-100 text-slate-500 border-slate-200 rounded-full",
                                isPartiallyOpenedRoll(fita) &&
                                  "opacity-50 hover:bg-slate-50"
                              )}
                            >
                              Fechar Manual
                            </Button>
                          )}
                          <Button
                            aria-label={`Editar ${fita.name}`}
                            variant="ghost"
                            size="icon"
                            onClick={() => onEditProduct(fita)}
                            className="h-8 w-8 text-slate-400 hover:text-primary"
                          >
                            <Pencil size={14} />
                          </Button>
                          <Button
                            aria-expanded={!!expandedTypes[fita.id]}
                            aria-label={
                              expandedTypes[fita.id]
                                ? `Recolher detalhes de ${fita.name}`
                                : `Expandir detalhes de ${fita.name}`
                            }
                            variant="ghost"
                            size="icon"
                            onClick={() =>
                              setExpandedTypes((prev) => ({
                                ...prev,
                                [fita.id]: !prev[fita.id],
                              }))
                            }
                            className={cn(
                              "h-8 w-8 transition-transform",
                              expandedTypes[fita.id] && "rotate-180"
                            )}
                          >
                            <ChevronDown size={14} />
                          </Button>
                        </div>
                      </div>

                      {/* Área Retrátil de Informação */}
                      {expandedTypes[fita.id] && (
                        <div className="mt-3 pt-3 border-t border-slate-200/50 animate-in slide-in-from-top-2 duration-300">
                          <div className="grid grid-cols-2 gap-4">
                            <div className="bg-white p-2 rounded-lg border border-slate-100 shadow-sm">
                              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">
                                Função Técnica (Tipo)
                              </span>
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-blue-50 text-blue-700 border-blue-100 italic"
                              >
                                {PRODUCT_TYPE_META[fita.type]?.label ??
                                  fita.type}
                              </Badge>
                              <p className="text-[9px] text-slate-500 mt-1 leading-tight font-medium">
                                Controle de metragem habilitado.
                              </p>
                            </div>
                            <div className="bg-white p-2 rounded-lg border border-slate-100 shadow-sm">
                              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">
                                Organização (Categoria)
                              </span>
                              <Badge
                                variant="outline"
                                className="text-[10px] bg-purple-50 text-purple-700 border-purple-100 font-bold"
                              >
                                {fita.category}
                              </Badge>
                              <p className="text-[9px] text-slate-500 mt-1 leading-tight font-medium">
                                Localização na vitrine do cliente.
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Status
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as RibbonStatusFilter)}
                className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="todos">Todos</option>
                <option value="FECHADO">Fechado</option>
                <option value="ABERTO">Aberto</option>
              </select>
            </label>
            {lines.length > 1 && (
              <label className="flex items-center gap-2 text-sm text-slate-600">
                Faixa de preço
                <select
                  value={activeLine}
                  onChange={(e) => setLineFilter(e.target.value)}
                  className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm"
                >
                  <option value="">Todas</option>
                  {lines.map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.label} ({l.count})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span className="text-sm text-slate-500">
              {tableRows.length} {tableRows.length === 1 ? "fita" : "fitas"}
            </span>
            {selectedIds.length > 0 && (
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-slate-700">
                  {selectedIds.length} {selectedIds.length === 1 ? "selecionada" : "selecionadas"}
                  {hiddenSelected > 0 && (
                    <span className="font-normal text-amber-700">
                      {" "}({hiddenSelected} fora do filtro)
                    </span>
                  )}
                </span>
                <Button variant="outline" className="h-11" onClick={() => setSelected(new Set())}>
                  Limpar seleção
                </Button>
                <Button
                  variant="destructive"
                  className="h-11 gap-2"
                  onClick={() => setBulkConfirm(true)}
                >
                  <Trash2 size={16} /> Excluir selecionadas
                </Button>
              </div>
            )}
          </div>
          <div className="border rounded-xl overflow-hidden shadow-sm">
            <Table>
              <TableHeader className="bg-slate-50 uppercase tracking-widest text-[10px] font-black">
                <TableRow>
                  <TableHead className="w-12">
                    <label className="flex h-11 w-11 cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-primary"
                        checked={allVisibleSelected}
                        onChange={toggleVisible}
                        aria-label="Selecionar as fitas que aparecem"
                      />
                    </label>
                  </TableHead>
                  <TableHead className="w-[80px]">Foto</TableHead>
                  <TableHead>{sortHead("name", "Nome")}</TableHead>
                  <TableHead>{sortHead("status", "Status")}</TableHead>
                  <TableHead>{sortHead("rollPrice", "Preço Rolo")}</TableHead>
                  <TableHead>{sortHead("meterPrice", "Preço Metro")}</TableHead>
                  <TableHead>{sortHead("remaining", "Restante")}</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tableRows.map((fita) => (
                    <TableRow
                      key={fita.id}
                      className={cn("hover:bg-slate-50/50", selected.has(fita.id) && "bg-primary/5")}
                    >
                      <TableCell>
                        <label className="flex h-11 w-11 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            className="h-5 w-5 accent-primary"
                            checked={selected.has(fita.id)}
                            onChange={() => toggleOne(fita.id)}
                            aria-label={`Selecionar ${fita.name}`}
                          />
                        </label>
                      </TableCell>
                      <TableCell>
                        <div className="w-10 h-10 rounded border overflow-hidden relative bg-white">
                          <SafeImage
                            src={fita.imageUrl}
                            alt={fita.name}
                            name={fita.name}
                            fill
                            sizes="40px"
                            className="object-cover"
                          />
                        </div>
                      </TableCell>
                      <TableCell className="font-bold text-slate-700">
                        {fita.name}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            fita.ribbonInventory?.status === "FECHADO"
                              ? "secondary"
                              : "default"
                          }
                          className={cn(
                            "text-[9px] font-black uppercase whitespace-normal text-center h-auto py-1",
                            fita.ribbonInventory?.status === "FECHADO"
                              ? "bg-blue-50 text-blue-600 border-blue-100 hover:bg-blue-50"
                              : "bg-purple-50 text-purple-600 border-purple-100 hover:bg-purple-50"
                          )}
                        >
                          {fita.ribbonInventory?.status === "FECHADO"
                            ? "Fechado"
                            : "Aberto"}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-medium text-slate-500">
                        {hasRollPrice(fita)
                          ? formatCurrency(fita.rollPrice)
                          : "—"}
                      </TableCell>
                      <TableCell className="font-medium text-slate-500">
                        {hasMeterPrice(fita)
                          ? `${formatCurrency(fita.price)}/m`
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className="text-xs font-bold text-slate-700">
                            {fita.ribbonInventory?.remainingMeters}m
                          </span>
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary"
                              style={{
                                width: `${
                                  ((fita.ribbonInventory
                                    ?.remainingMeters || 0) /
                                    (fita.ribbonInventory
                                      ?.totalRollMeters || 1)) *
                                  100
                                }%`,
                              }}
                            ></div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            aria-label={`Editar ${fita.name}`}
                            variant="ghost"
                            size="icon"
                            onClick={() => onEditProduct(fita)}
                            className="h-8 w-8"
                          >
                            <Pencil size={14} />
                          </Button>
                          <Button
                            aria-label={`Excluir ${fita.name}`}
                            variant="ghost"
                            size="icon"
                            onClick={() => setFitaToDelete(fita)}
                            className="h-8 w-8 text-red-500 hover:bg-red-50"
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </div>
          </div>
        )}

        {/* ===== CONFIGURAÇÃO DO LAÇO ===== */}
        <div className="bg-white p-6 rounded-xl shadow-sm space-y-6 mt-6 border border-slate-100">
          <div>
            <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
              <Gift size={20} className="text-primary" /> Configuração do Laço
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Gerencie os modelos e tamanhos disponíveis no montador de laços.
            </p>
          </div>

          {/* Modelos */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-700">Modelos de Laço</h3>
              <Button
                size="sm"
                variant="outline"
                className="gap-2 text-xs"
                onClick={() => {
                  const newModel = {
                    id: crypto.randomUUID(),
                    name: "Novo Modelo",
                    subtitle: "Descrição do modelo",
                    imageUrl: "",
                    sizeIds: [],
                  };
                  setSettings((prev: StoreSettings) => ({
                    ...prev,
                    bowModels: [...(prev.bowModels || []), newModel],
                  }));
                }}
              >
                <Plus size={14} /> Adicionar Modelo
              </Button>
            </div>
            <div className="space-y-3">
              {(settings.bowModels || []).map((model, idx) => {
                const modelSizeIds = getModelSizeIds(model);
                const toggleSize = (sizeId: string) => {
                  const nextSizeIds = modelSizeIds.includes(sizeId)
                    ? modelSizeIds.filter((id) => id !== sizeId)
                    : [...modelSizeIds, sizeId];
                  const updated = [...(settings.bowModels || [])];
                  updated[idx] = { ...updated[idx], sizeIds: nextSizeIds };
                  setSettings((prev: StoreSettings) => ({ ...prev, bowModels: updated }));
                };
                return (
                  <div key={model.id} className="flex items-start gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <ImageUploadModal
                      value={model.imageUrl}
                      folder="laco/models"
                      searchHint={model.name ? `laço ${model.name}` : undefined}
                      onChange={(url) => {
                        const updated = [...(settings.bowModels || [])];
                        updated[idx] = { ...updated[idx], imageUrl: url };
                        setSettings((prev: StoreSettings) => ({ ...prev, bowModels: updated }));
                      }}
                    />
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <Input
                          placeholder="Nome (ex: Bola)"
                          value={model.name}
                          onChange={(e) => {
                            const updated = [...(settings.bowModels || [])];
                            updated[idx] = { ...updated[idx], name: e.target.value };
                            setSettings((prev: StoreSettings) => ({ ...prev, bowModels: updated }));
                          }}
                          className={cn(
                            "text-sm",
                            LACO_WORD_REGEX.test(model.name) &&
                              "border-red-300 focus-visible:ring-red-300"
                          )}
                        />
                        {LACO_WORD_REGEX.test(model.name) && (
                          <p className="text-[10px] text-red-600 font-bold flex items-center gap-1 mt-1 leading-tight">
                            <AlertTriangle size={11} className="shrink-0" />
                            Não inclua &quot;Laço&quot; no nome — o carrinho já
                            adiciona esse prefixo (use só o formato, ex.: &quot;Bola&quot;).
                          </p>
                        )}
                      </div>
                      <Input
                        placeholder="Subtítulo"
                        value={model.subtitle}
                        onChange={(e) => {
                          const updated = [...(settings.bowModels || [])];
                          updated[idx] = { ...updated[idx], subtitle: e.target.value };
                          setSettings((prev: StoreSettings) => ({ ...prev, bowModels: updated }));
                        }}
                        className="text-sm"
                      />
                      <div>
                        <div className="flex flex-wrap gap-1.5">
                          {(settings.bowSizes || []).map((size) => {
                            const active = modelSizeIds.includes(size.id);
                            return (
                              <button
                                key={size.id}
                                type="button"
                                onClick={() => toggleSize(size.id)}
                                className={cn(
                                  "px-2.5 h-7 rounded-full text-xs font-bold border transition-colors",
                                  active
                                    ? "bg-primary text-white border-primary"
                                    : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
                                )}
                              >
                                {size.name}
                              </button>
                            );
                          })}
                        </div>
                        {modelSizeIds.length === 0 && (
                          <p className="text-[10px] text-red-600 font-bold flex items-center gap-1 mt-1 leading-tight">
                            <AlertTriangle size={11} className="shrink-0" />
                            Selecione ao menos um tamanho.
                          </p>
                        )}
                      </div>
                    </div>
                    <Button
                      aria-label={`Remover modelo ${model.name}`}
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-red-500 hover:bg-red-50 shrink-0"
                      onClick={() => {
                        setSettings((prev: StoreSettings) => ({
                          ...prev,
                          bowModels: (prev.bowModels || []).filter((_, i) => i !== idx),
                        }));
                      }}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                );
              })}
              {(settings.bowModels || []).length === 0 && (
                <p className="text-sm text-slate-400 text-center py-4">Nenhum modelo cadastrado.</p>
              )}
            </div>
          </div>

          {/* Tamanhos */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-700">Tamanhos</h3>
              <Button
                size="sm"
                variant="outline"
                className="gap-2 text-xs"
                onClick={() => {
                  const newSize = {
                    id: crypto.randomUUID(),
                    name: "Novo Tamanho",
                    price: 0,
                  };
                  setSettings((prev: StoreSettings) => ({
                    ...prev,
                    bowSizes: [...(prev.bowSizes || []), newSize],
                  }));
                }}
              >
                <Plus size={14} /> Adicionar Tamanho
              </Button>
            </div>
            <div className="space-y-3">
              {(settings.bowSizes || []).map((size, idx) => (
                <div key={size.id} className="flex flex-wrap items-center gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Input
                      placeholder="Nome (ex: Pequeno)"
                      value={size.name}
                      onChange={(e) => {
                        const updated = [...(settings.bowSizes || [])];
                        updated[idx] = { ...updated[idx], name: e.target.value };
                        setSettings((prev: StoreSettings) => ({ ...prev, bowSizes: updated }));
                      }}
                      className="text-sm"
                    />
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">R$</span>
                      <Input
                        type="number"
                        placeholder="0,00"
                        value={size.price}
                        onChange={(e) => {
                          const updated = [...(settings.bowSizes || [])];
                          updated[idx] = { ...updated[idx], price: parseFloat(e.target.value) || 0 };
                          setSettings((prev: StoreSettings) => ({ ...prev, bowSizes: updated }));
                        }}
                        className="pl-9 text-sm"
                      />
                    </div>
                    <BowMetersInput
                      meters={size.meters}
                      label={`Metros de fita do laço ${size.name}`}
                      onChange={(m) => {
                        const updated = [...(settings.bowSizes || [])];
                        // Sem metragem tira o campo (o Firestore recusa undefined).
                        const { meters: _old, ...rest } = updated[idx];
                        updated[idx] = m != null ? { ...rest, meters: m } : rest;
                        setSettings((prev: StoreSettings) => ({ ...prev, bowSizes: updated }));
                      }}
                    />
                  </div>
                  {size.meters == null && (
                    <p className="basis-full text-xs text-amber-800">
                      Tamanho sem metragem: o laço não baixa o rolo aberto.
                    </p>
                  )}
                  <Button
                    aria-label={`Remover tamanho ${size.name}`}
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-red-500 hover:bg-red-50 shrink-0"
                    onClick={() => {
                      setSettings((prev: StoreSettings) => ({
                        ...prev,
                        bowSizes: (prev.bowSizes || []).filter((_, i) => i !== idx),
                      }));
                    }}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
              {(settings.bowSizes || []).length === 0 && (
                <p className="text-sm text-slate-400 text-center py-4">Nenhum tamanho cadastrado.</p>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-400">
            Clique em <strong>Salvar Configurações</strong> no topo para aplicar as alterações.
          </p>
        </div>
      </div>

      <ConfirmDialog
        open={!!fitaToDelete}
        onOpenChange={(open) => !open && setFitaToDelete(null)}
        title={`Excluir a fita "${fitaToDelete?.name}"?`}
        confirmLabel="Excluir"
        loading={deletingFita}
        onConfirm={handleDeleteFita}
      />

      <ConfirmDialog
        open={bulkConfirm}
        onOpenChange={(open) => !open && bulkProgress == null && setBulkConfirm(false)}
        title={
          bulkProgress != null
            ? "Excluindo fitas…"
            : `Excluir ${selectedIds.length} ${selectedIds.length === 1 ? "fita" : "fitas"}?`
        }
        description={
          bulkProgress != null
            ? `${bulkProgress} de ${bulkTotal}`
            : "As fitas saem da loja e os itens delas voltam para a fila do Noturno, para cadastrar de novo se precisar."
        }
        confirmLabel="Excluir"
        loading={bulkProgress != null}
        onConfirm={handleBulkDelete}
      />

      <ConfirmDialog
        open={!!perMeterAction}
        onOpenChange={(open) => !open && !perMeterSaving && setPerMeterAction(null)}
        title={
          perMeterAction?.kind === "devolver"
            ? `Devolver "${perMeterAction.fita.name}" ao rolo fechado?`
            : `Encerrar "${perMeterAction?.fita.name}"?`
        }
        description={
          perMeterAction == null
            ? undefined
            : perMeterAction.kind === "devolver"
              ? `A fita sai da venda por metro. ${hasSoldFromRoll(perMeterAction.fita) ? "Já foram vendidos metros deste rolo: a sobra deixa de ser controlada no site. " : ""}Lembre de devolver 1 rolo no Noturno.`
              : (perMeterAction.fita.ribbonInventory?.remainingMeters ?? 0) > 0
                ? `Encerrar com ${perMeterAction.fita.ribbonInventory?.remainingMeters} m restantes? A sobra fica registrada no produto e já dá para abrir o próximo rolo.`
                : "O rolo acabou. Já dá para abrir o próximo."
        }
        confirmLabel={perMeterAction?.kind === "devolver" ? "Devolver" : "Encerrar"}
        loading={perMeterSaving}
        onConfirm={handlePerMeterAction}
      />

      <OpenRibbonRollModal
        products={allProducts}
        fita={fitaToOpen}
        onOpenChange={(open) => !open && setFitaToOpen(null)}
        onOpened={() => setFitaToOpen(null)}
      />
    </div>
  );
}
