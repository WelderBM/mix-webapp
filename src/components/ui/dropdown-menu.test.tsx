// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";

describe("DropdownMenu", () => {
  it("respeita a preferência por movimento reduzido no conteúdo e no item", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>Ações</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Editar</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    expect(screen.getByRole("menu")).toHaveClass(
      // O seletor data-state da animação tem especificidade maior.
      "motion-reduce:animate-none!",
    );
    expect(screen.getByRole("menuitem")).toHaveClass(
      "motion-reduce:transition-none",
    );
  });
});
