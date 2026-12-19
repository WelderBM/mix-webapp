// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { AskWhatsAppButton } from "./AskWhatsAppButton";

describe("AskWhatsAppButton", () => {
  it("avisa que abre em nova aba e inclui a mensagem codificada no link", () => {
    const text = "Olá! Tem balão azul & branco?";
    render(<AskWhatsAppButton text={text} />);

    const link = screen.getByRole("link", {
      name: "Perguntar no WhatsApp (abre em nova aba)",
    });
    const href = link.getAttribute("href");
    expect(href).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    expect(href).toContain(`?text=${encodeURIComponent(text)}`);
  });

  it("mantém o aviso de nova aba com rótulo personalizado", () => {
    render(<AskWhatsAppButton text="Tem estoque?" label="Consultar estoque" />);

    expect(
      screen.getByRole("link", { name: "Consultar estoque (abre em nova aba)" })
    ).toBeTruthy();
  });
});
