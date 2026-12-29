// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { StoreSection } from "@/types";
import { NaturaTab } from "./NaturaTab";

const section: StoreSection = {
  id: "perfumaria",
  title: "Perfumaria Natura",
  type: "product_shelf",
  width: "full",
  source: { mode: "manual", productIds: [] },
  isActive: true,
};

const block = {
  id: "seo-1",
  position: 0,
  title: "Guia de perfumes",
  content: "<p>Texto</p>",
  isActive: true,
};

vi.mock("firebase/firestore", () => ({
  doc: () => ({}),
  setDoc: vi.fn(),
  onSnapshot: (_ref: unknown, callback: (snapshot: unknown) => void) => {
    callback({
      exists: () => true,
      data: () => ({ sections: [section], seoBlocks: [block] }),
    });
    return vi.fn();
  },
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("sonner", () => ({ toast: {} }));

describe("NaturaTab — nomes acessíveis dos botões", () => {
  it("identifica a ação e o alvo em cada seção e bloco SEO", () => {
    render(<NaturaTab allProducts={[]} />);

    for (const name of [
      "Mover a seção Perfumaria Natura para cima",
      "Mover a seção Perfumaria Natura para baixo",
      "Ocultar a seção Perfumaria Natura",
      "Editar a seção Perfumaria Natura",
      "Apagar a seção Perfumaria Natura",
      "Ocultar o bloco SEO Guia de perfumes",
      "Editar o bloco SEO Guia de perfumes",
      "Apagar o bloco SEO Guia de perfumes",
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });
});
