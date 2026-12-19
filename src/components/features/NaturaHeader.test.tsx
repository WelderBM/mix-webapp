// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const { useCartStore } = vi.hoisted(() => ({ useCartStore: vi.fn() }));
vi.mock("@/store/cartStore", () => ({ useCartStore }));

import { NaturaHeader } from "./NaturaHeader";

afterEach(cleanup);

describe("NaturaHeader", () => {
  it.each([
    { quantity: 0, open: false, name: "Abrir carrinho" },
    { quantity: 1, open: false, name: "Abrir carrinho, 1 item" },
    { quantity: 3, open: false, name: "Abrir carrinho, 3 itens" },
    { quantity: 3, open: true, name: "Fechar carrinho, 3 itens" },
  ])('anuncia "$name" e aria-expanded=$open', ({ quantity, open, name }) => {
    useCartStore.mockReturnValue({
      items: quantity > 0 ? [{ type: "SIMPLE", quantity }] : [],
      isCartOpen: open,
      openCart: vi.fn(),
      closeCart: vi.fn(),
    });

    render(<NaturaHeader />);

    const button = screen.getByRole("button", { name });
    expect(button.getAttribute("aria-expanded")).toBe(String(open));
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("link").querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    if (quantity > 0) {
      expect(screen.getByText(String(quantity)).getAttribute("aria-hidden")).toBe("true");
    }
  });
});
