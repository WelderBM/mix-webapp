// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ProductVariationImageManager } from "./ProductVariationImageManager";

describe("ProductVariationImageManager", () => {
  it("identifica a variação no botão e remove a imagem da variação escolhida", () => {
    const onChange = vi.fn();
    render(
      <ProductVariationImageManager
        images={[]}
        variants={[
          {
            id: "azul",
            type: "Modelo",
            name: "Azul",
            attributes: { Cor: "Azul" },
            inStock: true,
            imageId: "foto-azul",
            imageUrl: "/azul.jpg",
          },
          {
            id: "grande",
            type: "Tamanho",
            name: "G",
            inStock: true,
            imageId: "foto-g",
            imageUrl: "/g.jpg",
          },
        ]}
        onChange={onChange}
      />
    );

    expect(
      screen.getByRole("button", { name: "Remover imagem da variação Cor: Azul" })
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Remover imagem da variação Tamanho: G" })
    );

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toStrictEqual({
      variantId: "grande",
      variantPatch: { imageId: undefined, imageUrl: undefined },
    });
  });
});
