import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

// Centavos do valor como a TELA mostra: formata com o mesmo `formatCurrency`
// da UI e lê os dígitos ("R$ 1.234,56" → 123456). `Math.round(v*100)` pode
// divergir do texto exibido em ponto flutuante; comparar o exibido garante
// que "subiu 1 centavo na tela" é sempre detectado (item 5). Só valores ≥ 0.
export function displayedCents(value: number): number {
  return Number(formatCurrency(value).replace(/\D/g, ""));
}

// Funções de cor (necessárias para o tema)
export function hexToRgb(hex: string): string {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? `${parseInt(result[1], 16)} ${parseInt(result[2], 16)} ${parseInt(
        result[3],
        16
      )}`
    : "0 0 0";
}

export function getContrastColor(hexColor: string): string {
  const r = parseInt(hexColor.substr(1, 2), 16);
  const g = parseInt(hexColor.substr(3, 2), 16);
  const b = parseInt(hexColor.substr(5, 2), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 128 ? "#000000" : "#ffffff";
}

/**
 * Clareia (amount > 0) ou escurece (amount < 0) uma cor hexadecimal.
 * @param color  Cor em formato #RRGGBB
 * @param amount Valor entre -255 e 255
 * @returns      Nova cor em formato #RRGGBB
 */
export function adjustColor(color: string, amount: number): string {
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(color);
  if (!match) return "#000000";

  const delta = Number.isFinite(amount) ? amount : 0;
  const adjustChannel = (hex: string) => {
    const value = Math.round(parseInt(hex, 16) + delta);
    return Math.min(255, Math.max(0, value)).toString(16).padStart(2, "0");
  };
  return "#" + match.slice(1).map(adjustChannel).join("");
}
