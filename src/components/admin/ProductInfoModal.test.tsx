// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { Product } from "@/types";

vi.mock("@/lib/intake/actions", () => ({
  deleteProducts: vi.fn(() => new Promise(() => {})),
}));
vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ProductInfoModal } from "./ProductInfoModal";

const product: Product = {
  id: "caneca1",
  name: "Caneca vermelha",
  imageUrl: "",
  type: "STANDARD_ITEM",
  category: "Presentes",
  subcategory: "Canecas",
  unit: "un",
  inStock: true,
  disabled: false,
  description: "",
};

describe("ProductInfoModal (#853)", () => {
  it("pede confirmação e mostra Excluindo… com o botão desabilitado enquanto aguarda", () => {
    render(
      <ProductInfoModal
        product={product}
        open
        onOpenChange={vi.fn()}
        onEdit={vi.fn()}
        onDeleted={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Excluir" }));
    fireEvent.click(screen.getByRole("button", { name: "Sim, excluir" }));

    const pending = screen.getByRole("button", { name: "Excluindo…" });
    expect(pending.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByText("Sim, excluir")).toBeNull();
  });
});
