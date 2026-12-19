// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Product } from "@/types";

const { getDocs } = vi.hoisted(() => ({ getDocs: vi.fn() }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  getDocs,
  query: vi.fn(),
  updateDoc: vi.fn(),
  where: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/imageSearch/client", () => ({ findRibbonPhotos: vi.fn().mockResolvedValue({}) }));

import { RibbonPhotoRefresh } from "./RibbonPhotoRefresh";

const candidato = {
  id: "fita-1",
  name: "Fita Cetim Azul",
  type: "RIBBON",
  category: "Fitas",
  unit: "m",
  inStock: true,
  sourceCode: "123",
  images: [{ id: "cover", url: "https://exemplo.com/desenho.jpg", isCover: true }],
} as Product;

describe("RibbonPhotoRefresh", () => {
  it("anuncia o progresso somente enquanto procura fotos", async () => {
    let liberar!: () => void;
    const gate = new Promise<void>((resolve) => { liberar = resolve; });
    getDocs.mockImplementationOnce(async () => {
      await gate;
      return { forEach: () => {} };
    });

    try {
      render(<RibbonPhotoRefresh open onOpenChange={vi.fn()} products={[candidato]} />);
      const procurar = screen.getByRole("button", { name: "Procurar fotos de 1 fitas" });
      expect(procurar).toHaveAttribute("aria-busy", "false");
      expect(screen.queryByRole("status")).not.toBeInTheDocument();

      fireEvent.click(procurar);
      expect(procurar).toHaveAttribute("aria-busy", "true");
      expect(procurar).toBeDisabled();
      expect(screen.getByRole("status")).toHaveTextContent(/Lendo os nomes do Noturno/);
    } finally {
      liberar();
    }

    const trocar = await screen.findByRole("button", { name: "Trocar 0 fotos" });
    expect(trocar).toHaveAttribute("aria-busy", "false");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
