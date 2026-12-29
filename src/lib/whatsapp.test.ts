import { describe, expect, it } from "vitest";
import { categoryQuestionText, searchQuestionText, DEFAULT_STORE_WHATSAPP, pageHelloText, productQuestionText, storeWhatsAppUrl } from "./whatsapp";

describe("whatsapp (#460)", () => {
  it("usa só os dígitos do número configurado", () => {
    expect(storeWhatsAppUrl("+55 (95) 98424-4194", "oi")).toBe("https://wa.me/5595984244194?text=oi");
  });

  it("adiciona o DDI 55 ao celular com DDD", () => {
    expect(storeWhatsAppUrl("(95) 98424-4194", "oi")).toBe("https://wa.me/5595984244194?text=oi");
  });

  it("adiciona o DDI 55 ao fixo com DDD", () => {
    expect(storeWhatsAppUrl("(95) 3623-1234", "oi")).toBe("https://wa.me/559536231234?text=oi");
  });

  it("sem número configurado cai no da loja", () => {
    expect(storeWhatsAppUrl("", "oi")).toBe(`https://wa.me/${DEFAULT_STORE_WHATSAPP}?text=oi`);
    expect(storeWhatsAppUrl(undefined, "oi")).toContain(DEFAULT_STORE_WHATSAPP);
  });

  it("codifica a mensagem", () => {
    const url = storeWhatsAppUrl("5595984244194", productQuestionText("Fita Maxi 32mm & Rosa", "https://x.com/p?a=1"));
    expect(decodeURIComponent(url.split("?text=")[1])).toBe(
      "Oi! Vocês têm Fita Maxi 32mm & Rosa disponível? https://x.com/p?a=1"
    );
  });

  it("mensagem genérica de página", () => {
    expect(pageHelloText("https://www.mixnovidades.com/fitas")).toBe("Oi! Vim pelo site da Mix: https://www.mixnovidades.com/fitas");
    expect(pageHelloText()).toBe("Oi! Vim pelo site da Mix.");
  });

  it("categoria vazia pede para verificar, sem prometer (#477)", () => {
    expect(categoryQuestionText(" Papelaria ", "https://www.mixnovidades.com/categoria/papelaria")).toBe(
      "Oi! Procurei Papelaria no site e não achei. Vocês podem verificar na loja? https://www.mixnovidades.com/categoria/papelaria"
    );
    expect(categoryQuestionText("Papelaria")).not.toContain("têm");
  });

  it("busca vazia cita o termo e, quando houver, o item da fila (#477)", () => {
    expect(searchQuestionText(" cetim azul ")).toBe('Oi! Procurei "cetim azul" no site e não achei. Vocês podem verificar se tem na loja?');
    expect(searchQuestionText("cetim azul", "Fita cetim azul 22mm")).toBe(
      'Oi! Procurei "cetim azul" no site e não achei. Vocês podem verificar se tem Fita cetim azul 22mm na loja?'
    );
  });
});
