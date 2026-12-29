// Links de WhatsApp da loja (#460). O número vem das Configurações
// (`settings.whatsappNumber`); vazio, cai no número da loja.

export const DEFAULT_STORE_WHATSAPP = "5595984244194";

export function storeWhatsAppUrl(number: string | null | undefined, text: string): string {
  const digits = (number ?? "").replace(/\D/g, "") || DEFAULT_STORE_WHATSAPP;
  // O wa.me exige o DDI do Brasil quando a loja salva só DDD e telefone.
  const phone = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

// Pergunta pronta do botão "Perguntar no WhatsApp": a atendente já sabe do
// que se trata sem perguntar de volta.
export function productQuestionText(productName: string, url?: string): string {
  const base = `Oi! Vocês têm ${productName.trim()} disponível?`;
  return url ? `${base} ${url}` : base;
}

export function pageHelloText(url?: string): string {
  return url ? `Oi! Vim pelo site da Mix: ${url}` : "Oi! Vim pelo site da Mix.";
}

// Categoria vazia (#477): o site ainda não tem tudo da loja física, então
// convida a perguntar em vez de deixar a pessoa ir embora. "Podemos
// verificar", nunca "temos": o site não promete o que não conferiu.
export function categoryQuestionText(categoryName: string, url?: string): string {
  const base = `Oi! Procurei ${categoryName.trim()} no site e não achei. Vocês podem verificar na loja?`;
  return url ? `${base} ${url}` : base;
}

// Busca sem resultado (#477): com o nome do item da fila quando houver.
export function searchQuestionText(term: string, itemName?: string): string {
  const t = term.trim();
  return itemName
    ? `Oi! Procurei "${t}" no site e não achei. Vocês podem verificar se tem ${itemName.trim()} na loja?`
    : `Oi! Procurei "${t}" no site e não achei. Vocês podem verificar se tem na loja?`;
}
