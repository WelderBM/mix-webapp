// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ProductNotFound from "./not-found";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));

describe("ProductNotFound", () => {
  it("exibe o emoji sem incluí-lo no nome acessível do título", () => {
    render(<ProductNotFound />);

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Produto não encontrado",
    });
    expect(heading).toHaveTextContent("😕");
  });

  it("explica a indisponibilidade e usa a altura mínima dinâmica da tela", () => {
    const { container } = render(<ProductNotFound />);

    expect(
      screen.getByText("Este produto não está mais disponível na Mix Novidades."),
    ).toBeVisible();
    expect(container.firstElementChild).toHaveClass("min-h-dvh");
  });
});
