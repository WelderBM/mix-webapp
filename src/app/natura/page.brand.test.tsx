// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import NaturaPage from "./page";

// PR #605 — regressões visuais da landing Natura. Complementa page.test.tsx
// (hero sem banco de imagem, copy sem "linha completa" e texto do aviso):
// aqui o foco é a paleta dos cards de linha (sem roxo/rosa/verde de marca
// alheia), Unsplash mesmo via /_next/image?url= e a posição/estrutura do
// aviso de marcas de terceiros.

// Server Component async que lê o Firestore: tudo mockado com coleções
// vazias para renderizar sem rede (mesmo padrão de page.test.tsx).
vi.mock("@/lib/firebase", () => ({ db: {}, auth: {}, storage: {} }));
vi.mock("firebase/firestore", async () => {
  const actual = await vi.importActual<typeof import("firebase/firestore")>(
    "firebase/firestore"
  );
  return {
    ...actual,
    collection: vi.fn(),
    query: vi.fn(),
    orderBy: vi.fn(),
    doc: vi.fn(),
    getDocs: vi.fn().mockResolvedValue({ docs: [] }),
    getDoc: vi.fn().mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    }),
  };
});

const LINES = ["Kaiak", "Ekos", "Tododia", "Chronos"] as const;

// Utilitário Tailwind de roxo/rosa (qualquer prefixo: bg-, text-, border-,
// from-, via-, to-, fill-, stroke-, ring-, hover:…).
const PURPLE_PINK = /(?:^|[\s:"])(?:[a-z]+-)*(?:purple|pink|fuchsia|violet|rose)-(?:50|[1-9]00|950)\b/;
// Verde "de marca" (o verde Natura não é cor da Mix).
const GREEN = /(?:^|[\s:"])(?:[a-z]+-)*(?:green|emerald|lime|teal)-(?:50|[1-9]00|950)\b/;
const GRADIENT = /(?:^|[\s:"])(?:bg-gradient-|bg-linear-|from-|via-)/;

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

async function renderPage() {
  const jsx = await NaturaPage();
  return render(jsx);
}

function lineCard(name: string): HTMLElement {
  const heading = screen.getByRole("heading", { level: 3, name });
  // <div card><div ícone/><h3/><p/></div> — o card é o pai direto do h3.
  const card = heading.parentElement;
  if (!card) throw new Error(`card da linha ${name} não encontrado`);
  return card;
}

describe("NaturaPage — paleta dos cards de linha", () => {
  it.each(LINES)("card %s não usa roxo, rosa, verde nem gradiente", async (name) => {
    await renderPage();
    const html = lineCard(name).outerHTML;
    expect(html).not.toMatch(PURPLE_PINK);
    expect(html).not.toMatch(GREEN);
    expect(html).not.toMatch(GRADIENT);
  });

  it.each(LINES)("card %s usa tokens da marca", async (name) => {
    await renderPage();
    expect(lineCard(name).className).toMatch(/\b(?:text|border|bg)-brand(?:-secondary|-accent|-soft)?\b/);
  });

  it("a página inteira não tem roxo/rosa residual", async () => {
    const { container } = await renderPage();
    expect(container.innerHTML).not.toMatch(PURPLE_PINK);
  });

  it("o ícone Leaf do título em flex não encolhe (shrink-0)", async () => {
    await renderPage();
    const h2 = screen.getByRole("heading", {
      level: 2,
      name: /Natura em Boa Vista: Perfumes/i,
    });
    const icon = h2.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("class") ?? "").toMatch(/\bshrink-0\b/);
  });
});

describe("NaturaPage — imagens", () => {
  it("nenhum src/srcset decodificado aponta para Unsplash, nem via /_next/image?url=", async () => {
    const { container } = await renderPage();
    const imgs = Array.from(container.querySelectorAll("img, source"));
    expect(imgs.length).toBeGreaterThan(0);
    for (const node of imgs) {
      for (const attr of ["src", "srcset", "srcSet", "data-src"]) {
        const raw = node.getAttribute(attr);
        if (!raw) continue;
        expect(deepDecode(raw)).not.toMatch(/unsplash/i);
      }
    }
  });

  it("innerHTML decodificado não menciona Unsplash", async () => {
    const { container } = await renderPage();
    expect(deepDecode(container.innerHTML)).not.toMatch(/unsplash/i);
  });
});

describe("NaturaPage — aviso de marcas de terceiros", () => {
  it("aparece fora do hero, com rótulo e link para a página Sobre", async () => {
    const { container } = await renderPage();
    const label = screen.getByText(/Marcas de terceiros:/i);
    expect(label.tagName).toBe("STRONG");

    const hero = container.querySelector("section");
    expect(hero?.contains(label)).toBe(false);

    const notice = label.closest("p");
    expect(notice?.textContent ?? "").toMatch(/Natura/);
    expect(notice?.textContent ?? "").toMatch(/loja varejista independente/i);

    expect(screen.getByRole("link", { name: /Sobre a Mix Novidades/i })).toHaveAttribute(
      "href",
      "/sobre"
    );
  });
});
