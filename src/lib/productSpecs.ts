import type { Product } from "@/types";
import { RIBBON_SUBCATEGORIES } from "@/lib/ribbonSubcategory";

// Ficha técnica da página de produto (#455 fatia 2): atributos com unidade
// explícita, só os que existem. Ajuda quem compra a decidir e dá ao Google
// texto estruturado da página.

export interface ProductSpec {
  label: string;
  value: string;
}

const FINISHES: readonly string[] = RIBBON_SUBCATEGORIES;

export function productSpecs(p: Product): ProductSpec[] {
  const out: ProductSpec[] = [];
  if (p.brand) out.push({ label: "Marca", value: p.brand });
  if (p.type === "RIBBON") {
    if (typeof p.width === "number" && p.width > 0) out.push({ label: "Largura", value: `${p.width} mm` });
    const meters = p.ribbonInventory?.totalRollMeters;
    if (typeof meters === "number" && meters > 0) out.push({ label: "Comprimento do rolo", value: `${meters} m` });
    if (p.subcategory && FINISHES.includes(p.subcategory)) out.push({ label: "Acabamento", value: p.subcategory });
    // Só afirma a forma de venda quando o cadastro diz qual é (revisão do #474).
    const status = p.ribbonInventory?.status;
    if (status === "ABERTO") out.push({ label: "Venda", value: "Por metro (a partir de 0,5 m)" });
    else if (status === "FECHADO") out.push({ label: "Venda", value: "Rolo fechado" });
  }
  if (p.balloonSizeLabel) out.push({ label: "Tamanho", value: p.balloonSizeLabel });
  if (typeof p.packQty === "number" && p.packQty > 1) out.push({ label: "Embalagem", value: `${p.packQty} unidades` });
  if (p.sourceCode) out.push({ label: "Código", value: p.sourceCode });
  return out;
}
