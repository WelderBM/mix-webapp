// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ProductImageManager } from "./ProductImageManager";

vi.mock("./ImageUploadModal", () => ({ ImageUploadModal: () => null }));
vi.mock("@/components/ui/SafeImage", () => ({ SafeImage: () => null }));

describe("ProductImageManager", () => {
  it("identifica os botões pelo rótulo ou posição e remove só a imagem escolhida", () => {
    const images = [
      { id: "a", url: "/azul.jpg", isCover: true, label: "Azul" },
      { id: "b", url: "/outra.jpg", isCover: false },
    ];
    const onChange = vi.fn();
    render(<ProductImageManager images={images} onChange={onChange} />);

    screen.getByRole("button", { name: "Remover imagem Azul" });
    fireEvent.click(screen.getByRole("button", { name: "Remover imagem 2" }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([images[0]]);
  });
});
