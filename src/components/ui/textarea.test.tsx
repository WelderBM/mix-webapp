// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Textarea } from "./textarea";

describe("Textarea", () => {
  it("mantém a transição padrão e a desativa com movimento reduzido", () => {
    const { getByRole } = render(<Textarea aria-label="Observações" />);
    const campo = getByRole("textbox", { name: "Observações" });

    expect(campo.classList).toContain("transition-[color,box-shadow]");
    expect(campo.classList).toContain("motion-reduce:transition-none");
  });
});
