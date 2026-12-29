"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSearchParamsPatch } from "@/hooks/useSearchParamsPatch";
import { Product } from "@/types";
import { Category } from "@/types/category";
import { Tag } from "@/types/tag";
import { getEffectiveUnitPrice } from "@/lib/ribbon-pricing";
import { CategoryManager } from "@/components/admin/CategoryManager";
import { TagManager } from "@/components/admin/TagManager";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProductInfoModal } from "@/components/admin/ProductInfoModal";
import { SafeImage } from "@/components/ui/SafeImage";
import {
  ProductTypeBadge,
  PRODUCT_TYPE_META,
  getVisibleProductTypes,
} from "@/components/ui/status-badge";
import {
  Plus,
  Package,
  Search,
  Filter,
  ChevronRight,
  Tags,
} from "lucide-react";
import {
  buildNameIndex,
  filterAdminProducts,
  PRODUCTS_PAGE_SIZE,
} from "./productsTabFilter";

interface ProductsTabProps {
  allProducts: Product[];
  categories: Category[];
  tags: Tag[];
  onEditProduct: (product: Product | null) => void;
  // `StoreSettings.features.customKitEnabled` (issue #108) — enquanto
  // desligada (padrão), esconde os 4 tipos exclusivos de kit do filtro de
  // Tipo (issue #165). Produto existente desses tipos continua listado
  // normalmente, só não é uma opção de filtro nova.
  customKitEnabled: boolean;
}

export function ProductsTab({
  allProducts,
  categories,
  tags,
  onEditProduct,
  customKitEnabled,
}: ProductsTabProps) {
  const searchParams = useSearchParams();
  const patchParams = useSearchParamsPatch();

  const [searchTerm, setSearchTerm] = useState(
    () => searchParams.get("nome") || ""
  );
  const [typeFilter, setTypeFilter] = useState<string>(
    () => searchParams.get("tipo") || "ALL"
  );
  const [categoryFilter] = useState<string>("ALL");
  const [productToView, setProductToView] = useState<Product | null>(null);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(
    () => searchParams.get("categorias") === "1"
  );
  const [isTagModalOpen, setIsTagModalOpen] = useState(
    () => searchParams.get("tags") === "1"
  );

  // O que a lista usa para filtrar: atualiza só quando a pessoa para de
  // digitar (#147), junto com a URL (sem router.replace a cada tecla).
  const [debouncedSearch, setDebouncedSearch] = useState(searchTerm);
  const [shown, setShown] = useState(PRODUCTS_PAGE_SIZE);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setShown(PRODUCTS_PAGE_SIZE);
      patchParams({ nome: searchTerm || undefined });
    }, 300);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm]);

  const handleTypeFilterChange = (value: string) => {
    setTypeFilter(value);
    setShown(PRODUCTS_PAGE_SIZE);
    patchParams({ tipo: value === "ALL" ? undefined : value });
  };

  const handleCategoryModalChange = (open: boolean) => {
    setIsCategoryModalOpen(open);
    patchParams({ categorias: open ? "1" : undefined });
  };

  const handleTagModalChange = (open: boolean) => {
    setIsTagModalOpen(open);
    patchParams({ tags: open ? "1" : undefined });
  };

  const nameIndex = useMemo(() => buildNameIndex(allProducts), [allProducts]);

  const filteredProducts = useMemo(
    () =>
      filterAdminProducts(
        allProducts,
        nameIndex,
        debouncedSearch,
        typeFilter,
        categoryFilter,
      ),
    [allProducts, nameIndex, debouncedSearch, typeFilter, categoryFilter],
  );
  const visibleProducts = filteredProducts.slice(0, shown);

  const visibleTypeFilterOptions = useMemo(
    () => getVisibleProductTypes(customKitEnabled),
    [customKitEnabled]
  );

  return (
    <div className="bg-white p-4 sm:p-6 rounded-xl shadow-sm">
      {/* BARRA DE FERRAMENTAS — toolbar de uma linha, sem moldura própria por
          filtro; busca cresce, Tipo tem largura fixa, ações ficam à direita.
          Em telas estreitas cada controle ocupa a linha inteira (empilha),
          virando linha única só a partir do breakpoint sm. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:flex-1 sm:min-w-[220px]">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            size={18}
          />
          <Input
            aria-label="Buscar produto por nome"
            placeholder="Buscar por nome..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>
        <div className="w-full sm:w-[170px] sm:shrink-0">
          <Select value={typeFilter} onValueChange={handleTypeFilterChange}>
            <SelectTrigger aria-label="Filtrar por tipo de produto">
              <div className="flex items-center gap-2">
                <Filter size={14} className="text-slate-400" />{" "}
                <SelectValue placeholder="Tipo" />
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Todos os Tipos</SelectItem>
              {visibleTypeFilterOptions.map((value) => (
                <SelectItem key={value} value={value}>
                  {PRODUCT_TYPE_META[value].filterLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto sm:ms-auto">
          <Button
            variant="outline"
            onClick={() => handleCategoryModalChange(true)}
            className="w-full sm:w-auto text-slate-600"
          >
            <Tags size={16} className="mr-2 text-slate-400" /> Categorias e
            Subcategorias
          </Button>
          <Button
            variant="outline"
            onClick={() => handleTagModalChange(true)}
            className="w-full sm:w-auto text-slate-600"
          >
            <Tags size={16} className="mr-2 text-slate-400" /> Tags e
            Coleções
          </Button>
          <Button
            onClick={() => onEditProduct(null)}
            className="w-full sm:w-auto bg-purple-600 hover:bg-purple-700"
          >
            <Plus size={16} className="mr-2" /> Novo Produto
          </Button>
        </div>
      </div>

      {/* TABELA — sem borda/sombra própria; a única superfície elevada é o
          card externo. Divisórias sutis entre linhas (default do Table). */}
      <div className="mt-4 border-t border-slate-100">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[64px]">Img</TableHead>
              <TableHead>Nome</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead className="hidden md:table-cell">Categ.</TableHead>
              <TableHead className="text-right">Preço</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleProducts.map((product) => (
              <TableRow
                key={product.id}
                onClick={() => setProductToView(product)}
                className="cursor-pointer hover:bg-slate-50"
              >
                <TableCell>
                  <div className="w-11 h-11 bg-slate-100 rounded-md overflow-hidden relative border border-slate-200">
                    {product.imageUrl ? (
                      <SafeImage
                        src={product.imageUrl}
                        alt={product.name}
                        name={product.name}
                        fill
                        sizes="44px"
                        className="object-cover"
                      />
                    ) : (
                      <Package
                        className="m-auto text-slate-300"
                        size={18}
                      />
                    )}
                  </div>
                </TableCell>
                <TableCell
                  className="font-medium max-w-[180px] sm:max-w-[320px] truncate"
                  title={product.name}
                >
                  {product.name}
                </TableCell>
                <TableCell>
                  <ProductTypeBadge type={product.type} />
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <Badge variant="secondary" className="text-[10px]">
                    {product.category || "-"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right whitespace-nowrap font-medium">
                  {(() => {
                    const price = getEffectiveUnitPrice(product);
                    return price != null ? `R$ ${price.toFixed(2)}` : "—";
                  })()}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  <button
                    type="button"
                    aria-label={`Ver ${product.name}`}
                    className="block ml-auto cursor-pointer"
                    onClick={(event) => {
                      event.stopPropagation();
                      setProductToView(product);
                    }}
                  >
                    <ChevronRight
                      size={16}
                      className="text-slate-300 ml-auto"
                    />
                  </button>
                </TableCell>
              </TableRow>
            ))}
            {filteredProducts.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="text-center py-12 text-slate-500"
                >
                  Nenhum produto encontrado.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {filteredProducts.length > shown && (
          <div className="mt-3 flex flex-col items-center gap-2">
            <p className="text-sm text-slate-500">
              Mostrando {shown} de {filteredProducts.length} produtos
            </p>
            <Button
              variant="outline"
              className="h-12 w-full sm:w-auto sm:px-8"
              onClick={() => setShown((n) => n + PRODUCTS_PAGE_SIZE)}
            >
              Mostrar mais{" "}
              {Math.min(PRODUCTS_PAGE_SIZE, filteredProducts.length - shown)}
            </Button>
          </div>
        )}
      </div>

      {/* MODAL ÚNICO DE PRODUTO (ver/editar/excluir/ver na loja) */}
      <ProductInfoModal
        product={productToView}
        open={!!productToView}
        onOpenChange={(o) => !o && setProductToView(null)}
        onEdit={(p) => {
          setProductToView(null);
          onEditProduct(p);
        }}
        onDeleted={() => setProductToView(null)}
      />

      {/* MODAL CATEGORIAS E SUBCATEGORIAS */}
      <Dialog open={isCategoryModalOpen} onOpenChange={handleCategoryModalChange}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Categorias e Subcategorias</DialogTitle>
            <DialogDescription className="sr-only">
              Gerencie as categorias e subcategorias dos produtos.
            </DialogDescription>
          </DialogHeader>
          <CategoryManager categories={categories} products={allProducts} />
        </DialogContent>
      </Dialog>

      {/* MODAL TAGS E COLEÇÕES */}
      <Dialog open={isTagModalOpen} onOpenChange={handleTagModalChange}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Tags e Coleções</DialogTitle>
            <DialogDescription className="sr-only">
              Gerencie as tags e coleções usadas nos produtos.
            </DialogDescription>
          </DialogHeader>
          <TagManager tags={tags} products={allProducts} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
