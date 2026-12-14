// @vitest-environment happy-dom
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("./StoreStatusBadge", () => ({
  StoreStatusBadge: () => <span data-testid="store-status">Aberto agora</span>,
}));
vi.mock("../ui/SafeImage", () => ({
  SafeImage: ({ alt }: { alt: string }) => <span role="img" aria-label={alt} />,
}));

import { StoreHeader } from "./StoreHeader";

afterEach(cleanup);

describe("StoreHeader (#670)", () => {
  it.each(["/baloes", "/fitas", "/categoria/presentes"])(
    "em %s (compact) some no celular (<md) e mantém faixa no desktop sem h1",
    (path) => {
      pathname = path;
      const { container } = render(<StoreHeader compact />);
      const wrapperClasses = (
        container.firstElementChild?.getAttribute("class") ?? ""
      ).split(/\s+/);
      expect(wrapperClasses).toContain("hidden");
      expect(wrapperClasses).toContain("md:block");
      // querySelector (não queryByRole): display:none tiraria um h1 indevido
      // da árvore acessível e o teste passaria falso (menor do cross-review).
      expect(container.querySelector("h1")).toBeNull();
      // A faixa continua no DOM para o desktop: foto e badge presentes.
      expect(container.querySelector('[role="img"]')).toBeTruthy();
      expect(screen.getByTestId("store-status")).toBeTruthy();
      expect(
        screen.queryByRole("link", { name: /Chamar no WhatsApp/i })
      ).toBeNull();
      expect(screen.queryByRole("link", { name: /Ver produtos/i })).toBeNull();
    }
  );

  it("na Home (não compact) mantém o cartão completo visível no celular e com h1", () => {
    pathname = "/";
    const { container } = render(<StoreHeader />);
    const wrapperClasses = (
      container.firstElementChild?.getAttribute("class") ?? ""
    ).split(/\s+/);
    expect(wrapperClasses).not.toContain("hidden");
    expect(wrapperClasses).not.toContain("md:block");
    expect(
      screen.getByRole("heading", { level: 1, name: "Mix Novidades" })
    ).toBeTruthy();
    expect(
      screen.getByRole("img", {
        name: "Fachada da loja de presentes Mix Novidades",
      })
    ).toBeTruthy();
    expect(screen.getByTestId("store-status")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Chamar no WhatsApp/i })
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ver produtos/i })).toBeTruthy();
  });
});
