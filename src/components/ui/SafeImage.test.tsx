// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { SafeImage } from "./SafeImage";

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    <img src={src} alt={alt} />
  ),
}));

afterEach(cleanup);

describe("SafeImage", () => {
  const props = { src: "/fita.jpg", width: 80, height: 80 };

  it("mantém alt vazio em imagens decorativas", () => {
    const { container } = render(<SafeImage {...props} alt="" />);
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("");
  });

  it("preserva o texto alternativo informado", () => {
    const { container } = render(<SafeImage {...props} alt="Fita vermelha" />);
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("Fita vermelha");
  });

  it("usa o texto padrão quando alt é omitido", () => {
    const { container } = render(<SafeImage {...props} />);
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("Imagem do produto");
  });
});
