// Faixa "site em transição" (#476, ideia do dono de 29/11): uma frase geral,
// em todas as páginas da loja, dizendo que muitos produtos da loja física
// ainda não estão no site e que o estoque está sendo atualizado. Complementa
// o texto produto a produto do #460.

export const DEFAULT_TRANSITION_TEXT =
  "Nosso site ainda está crescendo: muitos produtos da loja física ainda não aparecem aqui, e o estoque está sendo atualizado. Não achou o que procura? Chama a gente no WhatsApp que a gente verifica.";

export interface TransitionBannerSettings {
  enabled?: boolean;
  text?: string;
  // Último dia em que a faixa aparece, "AAAA-MM-DD" (fuso de Boa Vista).
  until?: string;
}

const STORE_TZ = "America/Boa_Vista";

// "AAAA-MM-DD" de hoje em Boa Vista.
function todayKey(nowMs: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: STORE_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(nowMs));
}

// Texto a mostrar, ou null quando a faixa não aparece: desligada, ausente
// (padrão desligado) ou depois da data de fim.
export function transitionBannerText(
  cfg: TransitionBannerSettings | null | undefined,
  nowMs: number
): string | null {
  if (!cfg?.enabled) return null;
  if (cfg.until && /^\d{4}-\d{2}-\d{2}$/.test(cfg.until) && todayKey(nowMs) > cfg.until) return null;
  const text = cfg.text?.trim();
  return text || DEFAULT_TRANSITION_TEXT;
}
