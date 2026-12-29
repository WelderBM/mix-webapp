// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { BackButton } from "./BackButton";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));

describe("BackButton", () => {
  it("mantém o nome acessível Voltar e oculta o ícone decorativo", () => {
    render(<BackButton />);

    const button = screen.getByRole("button", { name: "Voltar" });
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});
