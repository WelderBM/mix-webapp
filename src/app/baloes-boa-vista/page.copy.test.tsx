// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import BaloesBoaVistaPage, { metadata } from "./page";

vi.mock("@/lib/storeWhatsAppServer", () => ({
  getStoreWhatsAppNumber: vi.fn().mockResolvedValue(undefined),
}));

// PR #605 — regressões de copy e de imagem da landing de balões.
// Complementa page.test.tsx (hero sem imagem/bg-cover e foto da fachada):
// aqui o foco é (1) o texto não associar balões a crianças, não vender a
// loja como "tudo em promoção" e não prometer estoque; (2) nenhuma imagem
// de banco (Unsplash) nem mesmo passando pelo otimizador do Next, que
// reescreve o src para /_next/image?url=<URL-encodada>.

const CHILDREN = /crian[çc]as?|infantil|infantis|\bkids?\b|beb[êe]s?|\bfilh[oa]s?\b|pequenos/i;
const BLANKET_PROMO =
  /promo[çc][ãa]o|promo[çc][õo]es|em oferta|ofert[ãa]o|desconto|liquida[çc][ãa]o|imperd[íi]ve(?:l|is)|menor pre[çc]o|pre[çc]o baixo|mais barato|black friday|queima/i;
const STOCK_PROMISE =
  /estoque garantido|sempre em estoque|sempre dispon[íi]ve(?:l|is)|pronta[- ]entrega|tudo em estoque|maior variedade|todas as cores|nunca falta|temos tudo|completo estoque|estoque completo/i;

// Decodifica até estabilizar (cobre URL encodada 1x pelo next/image e 2x
// por algum proxy); se a string tiver % malformado, devolve o que já tem.
function deepDecode(value: string): string {
  let current = value;
  for (let i = 0; i < 3; i++) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      return current;
    }
    if (next === current) return current;
    current = next;
  }
  return current;
}

function allImageSources(root: HTMLElement): string[] {
  const nodes = Array.from(root.querySelectorAll("img, source"));
  return nodes.flatMap((node) =>
    ["src", "srcset", "srcSet", "data-src"]
      .map((attr) => node.getAttribute(attr))
      .filter((v): v is string => !!v)
      .map(deepDecode)
  );
}

function visibleCopy(root: HTMLElement): string {
  const alts = Array.from(root.querySelectorAll("img"))
    .map((img) => img.getAttribute("alt") ?? "")
    .join(" ");
  return `${root.textContent ?? ""} ${alts}`;
}

async function renderPage() {
  const jsx = await BaloesBoaVistaPage();
  return render(jsx);
}

describe("BaloesBoaVistaPage — copy", () => {
  it("não associa balões a crianças (texto visível, alt e metadata)", async () => {
    const { container } = await renderPage();
    expect(visibleCopy(container)).not.toMatch(CHILDREN);
    expect(String(metadata.title)).not.toMatch(CHILDREN);
    expect(String(metadata.description)).not.toMatch(CHILDREN);
    expect((metadata.keywords as string[]).join(" ")).not.toMatch(CHILDREN);
  });

  it("não vende a loja como promoção geral", async () => {
    const { container } = await renderPage();
    expect(visibleCopy(container)).not.toMatch(BLANKET_PROMO);
    expect(String(metadata.description)).not.toMatch(BLANKET_PROMO);
  });

  it("não promete estoque e condiciona disponibilidade ao atendimento", async () => {
    const { container } = await renderPage();
    const text = visibleCopy(container);
    expect(text).not.toMatch(STOCK_PROMISE);
    expect(String(metadata.description)).not.toMatch(STOCK_PROMISE);
    // Lado positivo: a página diz que depende do estoque e confirma no WhatsApp.
    expect(text).toMatch(/conforme o estoque/i);
    expect(text).toMatch(/confirm\w* (a )?disponibilidade/i);
  });
});

describe("BaloesBoaVistaPage — imagens", () => {
  it("nenhum src/srcset (decodificado) de imagem aponta para Unsplash", async () => {
    const { container } = await renderPage();
    const sources = allImageSources(container);
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      expect(source).not.toMatch(/unsplash/i);
    }
  });

  it("o otimizador do Next não esconde banco de imagem: a URL dentro de /_next/image é a foto local", async () => {
    const { container } = await renderPage();
    // Cada candidato cru (src e cada item do srcset), sem decodificar antes:
    // URLSearchParams já decodifica o url= interno sem quebrar no & dele.
    const candidates = Array.from(container.querySelectorAll("img, source")).flatMap((node) => [
      node.getAttribute("src") ?? "",
      ...(node.getAttribute("srcset") ?? node.getAttribute("srcSet") ?? "")
        .split(",")
        .map((entry) => entry.trim().split(/\s+/)[0]),
    ]);
    const optimized = candidates.filter((c) => c.includes("/_next/image"));
    // Se a página passar a usar <img> cru, este bloco fica vazio e o teste
    // anterior continua cobrindo; quando usa next/image, a url= interna tem
    // que ser a fachada local, não um host externo.
    for (const candidate of optimized) {
      const inner = new URL(candidate, "http://localhost").searchParams.get("url");
      expect(inner).toBeTruthy();
      expect(inner).toMatch(/^\//);
      expect(deepDecode(inner ?? "")).not.toMatch(/unsplash/i);
    }
  });

  it("innerHTML decodificado também não menciona Unsplash (inline style, data-*, etc.)", async () => {
    const { container } = await renderPage();
    expect(deepDecode(container.innerHTML)).not.toMatch(/unsplash/i);
  });
});
