// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, screen, within } from "@testing-library/react";
import { ProductImageGallery } from "./ProductImageGallery";
import type { ProductImage } from "@/types/product";

// PR #605 — a miniatura selecionada saiu do roxo para o vermelho da marca
// (border-brand + ring-brand-soft). Testa por índice (ordem visual, já com a
// capa reordenada para o início) e pelo alt de cada miniatura.

// Caminhos locais: next/image não precisa de remotePatterns no teste.
const IMAGES: ProductImage[] = [
  { id: "a", url: "/fotos/produto-frente.webp", isCover: false, label: "Frente" },
  { id: "b", url: "/fotos/produto-verso.webp", isCover: false, label: "Verso" },
  { id: "c", url: "/fotos/produto-lado.webp", isCover: true, label: "Lado" },
];

const PURPLE_PINK = /(?:^|[\s:"])(?:[a-z]+-)*(?:purple|pink|fuchsia|violet)-(?:50|[1-9]00|950)\b/;

function renderGallery(selectedImageUrl: string | null, extra: Partial<React.ComponentProps<typeof ProductImageGallery>> = {}) {
  const onSelectImage = vi.fn();
  const utils = render(
    <ProductImageGallery
      images={IMAGES}
      productName="Produto Teste"
      selectedImageUrl={selectedImageUrl}
      onSelectImage={onSelectImage}
      imageLabel={null}
      {...extra}
    />
  );
  // Miniaturas = botões com <img> dentro (setas e "tela cheia" não têm).
  const thumbs = () =>
    Array.from(utils.container.querySelectorAll("button")).filter((b) => b.querySelector("img"));
  return { ...utils, onSelectImage, thumbs };
}

function isSelected(button: HTMLElement) {
  return button.classList.contains("border-brand");
}

describe("ProductImageGallery — miniatura selecionada", () => {
  it("marca só a miniatura do índice selecionado com border-brand e ring-brand-soft", () => {
    const { thumbs } = renderGallery(IMAGES[1].url);
    const list = thumbs();
    expect(list).toHaveLength(3);

    expect(list.map(isSelected)).toEqual([false, true, false]);
    expect(list[1]).toHaveClass("border-brand", "ring-2", "ring-brand-soft");
    expect(list[0]).toHaveClass("border-slate-100");
    expect(list[2]).toHaveClass("border-slate-100");
  });

  it("identifica a selecionada pelo alt da miniatura", () => {
    const { getByAltText } = renderGallery(IMAGES[0].url);
    expect(isSelected(getByAltText("Frente").closest("button") as HTMLElement)).toBe(true);
    expect(isSelected(getByAltText("Verso").closest("button") as HTMLElement)).toBe(false);
  });

  it("com capa definida, a capa vira índice 0 e a seleção acompanha a imagem (não a posição original)", () => {
    const { thumbs } = renderGallery(IMAGES[2].url, { coverImageId: "c" });
    const list = thumbs();
    expect(list[0].querySelector("img")?.getAttribute("alt")).toBe("Lado");
    expect(list.map(isSelected)).toEqual([true, false, false]);
  });

  it("clicar numa miniatura chama onSelectImage com a URL dela", () => {
    const { thumbs, onSelectImage } = renderGallery(IMAGES[0].url);
    fireEvent.click(thumbs()[2]);
    expect(onSelectImage).toHaveBeenCalledWith(IMAGES[2].url);
  });

  it("a seleção muda de miniatura quando o pai troca a URL", () => {
    const { thumbs, rerender, onSelectImage } = renderGallery(IMAGES[0].url);
    rerender(
      <ProductImageGallery
        images={IMAGES}
        productName="Produto Teste"
        selectedImageUrl={IMAGES[2].url}
        onSelectImage={onSelectImage}
        imageLabel={null}
      />
    );
    expect(thumbs().map(isSelected)).toEqual([false, false, true]);
  });

  it("não usa roxo/rosa em nenhum lugar da galeria", () => {
    const { container } = renderGallery(IMAGES[1].url);
    expect(container.innerHTML).not.toMatch(PURPLE_PINK);
  });
});

it("nomeia os controles da galeria e da tela cheia e seleciona a próxima imagem", () => {
  const images = [
    { id: "1", url: "/frente.jpg", isCover: true },
    { id: "2", url: "/lado.jpg", isCover: false, label: "Vista lateral" },
  ];
  const { onSelectImage } = renderGallery(images[0].url, { images });

  function controle(name: string, scope: Pick<typeof screen, "getByRole"> = screen) {
    const button = scope.getByRole("button", { name });
    expect(button.getAttribute("aria-label")).toBe(name);
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    return button;
  }

  const expandir = controle("Ver em tela cheia");
  controle("Imagem anterior");
  fireEvent.click(controle("Próxima imagem"));
  expect(onSelectImage).toHaveBeenCalledWith(images[1].url);

  fireEvent.click(expandir);
  const dialog = within(screen.getByRole("dialog"));
  controle("Imagem anterior", dialog);
  controle("Próxima imagem", dialog);
  dialog.getByRole("button", { name: "Ver imagem 1 de 2" });
  dialog.getByRole("button", { name: "Ver imagem 2 de 2 — Vista lateral" });
});
