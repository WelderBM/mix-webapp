// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Switch } from "./switch";

describe("Switch", () => {
  it("expande o alvo de toque acima e abaixo da trilha", () => {
    render(<Switch aria-label="Estoque" />);

    expect(screen.getByRole("switch", { name: "Estoque" })).toHaveClass(
      "relative",
      "before:absolute",
      "before:inset-x-0",
      "before:-inset-y-2",
    );
  });
});
