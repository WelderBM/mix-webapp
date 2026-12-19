// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import NotFound, { metadata } from "./not-found";

describe("404 da loja (#1023)", () => {
  it("define o título da página em português", () => {
    expect(metadata.title).toBe("Página não encontrada");
  });

  it("mostra a mensagem e oferece um link para a página inicial", () => {
    render(<NotFound />);
    screen.getByRole("heading", { level: 1, name: "Página não encontrada" });
    const link = screen.getByRole("link", { name: "Voltar para a loja" });
    expect(link.getAttribute("href")).toBe("/");
  });
});
