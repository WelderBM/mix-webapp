// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProductVariationManager } from "./ProductVariationManager";

describe("ProductVariationManager — nomes acessíveis", () => {
  it("identifica as ações e o estoque de cada variação pelo nome", () => {
    render(
      <ProductVariationManager
        variants={[
          { id: "g", type: "Tamanho", name: "G", inStock: true },
          { id: "m", type: "Tamanho", name: "M", inStock: false },
        ]}
        onChange={vi.fn()}
      />
    );

    for (const name of [
      "Remover variação G",
      "Mover variação G para baixo",
      "Mover variação M para cima",
    ]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(
      screen.getByRole("switch", { name: "Variação M em estoque" })
    ).toBeTruthy();
    expect(screen.getAllByLabelText("Nome da variação")).toHaveLength(2);
    expect(screen.getAllByLabelText("Tipo da variação")).toHaveLength(2);
  });

  it("usa a posição quando faltam nomes", () => {
    render(
      <ProductVariationManager
        variants={[{ id: "nova", type: "Cor", name: "", inStock: true }]}
        onChange={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "Remover dimensão 2" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remover variação 1" })).toBeTruthy();
    expect(screen.getByLabelText("Preço da variação")).toBeTruthy();
  });
});
