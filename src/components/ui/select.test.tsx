// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";

describe("Select", () => {
  it("respeita a preferência por movimento reduzido no botão e no conteúdo", () => {
    render(
      <Select open>
        <SelectTrigger aria-label="Categoria">
          <SelectValue placeholder="Selecione uma categoria" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="baloes">Balões</SelectItem>
        </SelectContent>
      </Select>,
    );

    // Com o portal aberto, o Radix oculta o botão da árvore de acessibilidade.
    const trigger = screen.getByRole("combobox", { expanded: true, hidden: true });
    expect(trigger).toHaveClass("motion-reduce:transition-none");
    expect(screen.getByRole("listbox")).toHaveClass(
      // O seletor data-state da animação tem especificidade maior.
      "motion-reduce:animate-none!",
    );
  });
});
