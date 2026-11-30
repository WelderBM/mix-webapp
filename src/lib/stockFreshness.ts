// Quanto o site pode afirmar sobre o estoque (#460). Regra do dono (27-29/11):
// o site só afirma o que o Noturno sustenta. Até N dias depois da última
// importação do Excel, diz "estoque conferido hoje/ontem/em DD/MM"; depois
// disso, não afirma nada e manda confirmar no WhatsApp. N fica nas
// Configurações do admin (padrão 2).

export const DEFAULT_STOCK_FRESH_DAYS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;
const STORE_TZ = "America/Boa_Vista";

export function stockFreshDays(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : DEFAULT_STOCK_FRESH_DAYS;
}

export type StockFreshness =
  | { kind: "fresh"; when: string } // "hoje", "ontem" ou "em 27/11"
  | { kind: "unknown" };

// Dia do calendário em Boa Vista, para "hoje"/"ontem" não virarem à meia-noite UTC.
function dayKey(ms: number): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: STORE_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms)); // "2026-11-29"
  const [y, m, d] = parts.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function stockFreshness(
  checkedAtMs: number | null | undefined,
  freshDays: unknown,
  nowMs: number
): StockFreshness {
  if (checkedAtMs == null || !Number.isFinite(checkedAtMs)) return { kind: "unknown" };
  const age = nowMs - checkedAtMs;
  if (age < 0 || age > stockFreshDays(freshDays) * DAY_MS) return { kind: "unknown" };
  const days = dayKey(nowMs) - dayKey(checkedAtMs);
  if (days <= 0) return { kind: "fresh", when: "hoje" };
  if (days === 1) return { kind: "fresh", when: "ontem" };
  const label = new Intl.DateTimeFormat("pt-BR", {
    timeZone: STORE_TZ,
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(checkedAtMs));
  return { kind: "fresh", when: `em ${label}` };
}
