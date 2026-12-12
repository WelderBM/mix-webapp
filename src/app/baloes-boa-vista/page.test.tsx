// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import BaloesBoaVistaPage from "./page";

describe("BaloesBoaVistaPage", () => {
  it("renders the hero heading without throwing", () => {
    render(<BaloesBoaVistaPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: /Balões em Boa Vista/i })
    ).toBeTruthy();
  });

  it("não usa banco de imagem no hero nem bg-cover e mantém apenas foto real da loja", () => {
    const { container } = render(<BaloesBoaVistaPage />);

    // Sem imagem de fundo em CSS ("bg-cover") e sem banco de imagem no hero.
    expect(container.innerHTML).not.toContain("bg-cover");
    expect(container.innerHTML).not.toContain("images.unsplash.com");
    expect(container.querySelector("section")?.querySelector("img")).toBeNull();

    const storeImg = container.querySelector("img");
    expect(storeImg).not.toBeNull();
    expect(storeImg?.src).toContain("loja-fachada.webp");
  });
});
