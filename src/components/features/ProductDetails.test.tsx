// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProductDetails } from "./ProductDetails";

describe("ProductDetails (#455 fatia 2)", () => {
  it("mostra a ficha e como comprar, com endereço e pagamento da entrega", () => {
    render(
      <ProductDetails
        product={{ id: "a", name: "Fita", type: "RIBBON", width: 32, brand: "Albano", ribbonInventory: { status: "FECHADO", totalRollMeters: 100, remainingMeters: 100 } } as never}
      />
    );
    expect(screen.getByRole("heading", { name: "Detalhes" })).toBeTruthy();
    expect(screen.getByText("32 mm")).toBeTruthy();
    expect(screen.getByText("100 m")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Como comprar na Mix" })).toBeTruthy();
    expect(screen.getByText(/Doutor Sílvio Botelho/)).toBeTruthy();
    expect(screen.getByText(/pague com Pix ou dinheiro/)).toBeTruthy();
  });

  it("sem atributos, só o 'Como comprar'", () => {
    render(<ProductDetails product={{ id: "b", name: "X", type: "SIMPLE" } as never} />);
    expect(screen.queryByRole("heading", { name: "Detalhes" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Como comprar na Mix" })).toBeTruthy();
  });
});
