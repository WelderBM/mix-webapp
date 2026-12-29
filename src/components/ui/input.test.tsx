// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Input } from "./input";

describe("Input", () => {
  it("mantém a transição padrão e a desativa com movimento reduzido", () => {
    const { getByRole } = render(<Input aria-label="Nome" />);
    const campo = getByRole("textbox", { name: "Nome" });

    expect(campo.classList).toContain("transition-[color,box-shadow]");
    expect(campo.classList).toContain("motion-reduce:transition-none");
  });
});
