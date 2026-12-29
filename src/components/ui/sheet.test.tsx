// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./sheet";

describe("SheetContent", () => {
  it("identifica o botão de fechar em português para leitores de tela", () => {
    const { getByRole, queryByRole } = render(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Carrinho</SheetTitle>
          <SheetDescription>Confira os itens do pedido.</SheetDescription>
        </SheetContent>
      </Sheet>,
    );

    expect(getByRole("button", { name: "Fechar" })).toBeDefined();
    expect(queryByRole("button", { name: "Close" })).toBeNull();
  });
});
