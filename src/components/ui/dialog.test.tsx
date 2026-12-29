// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";

describe("DialogContent", () => {
  it("expõe o nome acessível do botão de fechar em português", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Detalhes do pedido</DialogTitle>
          <DialogDescription>Confira os itens do pedido.</DialogDescription>
        </DialogContent>
      </Dialog>
    );

    expect(screen.getByRole("button", { name: "Fechar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });
});
