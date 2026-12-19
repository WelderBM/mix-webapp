// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { SkipLink } from "./SkipLink";

describe("SkipLink", () => {
  it("oferece um salto para o conteúdo visível apenas ao receber foco", () => {
    const { getByRole } = render(<SkipLink />);
    const link = getByRole("link", { name: "Ir para o conteúdo" });

    expect(link).toHaveAttribute("href", "#conteudo");
    expect(link).toHaveClass("sr-only", "focus:not-sr-only");
  });
});
