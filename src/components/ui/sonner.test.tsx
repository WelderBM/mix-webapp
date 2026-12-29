// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { Toaster } from "./sonner";

vi.unmock("sonner");

describe("Toaster", () => {
  it("anuncia a região e o botão de fechar em pt-BR", async () => {
    render(<Toaster closeButton />);
    toast("Pedido salvo");

    expect(screen.getByRole("region", { name: /Notificações/ })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Fechar notificação" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close toast" })).not.toBeInTheDocument();
  });

  it("preserva o nome padrão com outras opções e aceita nomes personalizados", async () => {
    const { rerender } = render(<Toaster closeButton toastOptions={{ duration: 5000 }} />);
    toast("Pedido atualizado");

    expect(await screen.findByRole("button", { name: "Fechar notificação" })).toBeInTheDocument();
    rerender(
      <Toaster
        closeButton
        containerAriaLabel="Avisos"
        toastOptions={{ closeButtonAriaLabel: "Fechar aviso" }}
      />,
    );
    expect(screen.getByRole("region", { name: /Avisos/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fechar aviso" })).toBeInTheDocument();
  });
});
