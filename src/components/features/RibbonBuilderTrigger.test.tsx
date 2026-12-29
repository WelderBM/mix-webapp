// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RibbonBuilderTrigger } from "./RibbonBuilderTrigger";

describe("RibbonBuilderTrigger", () => {
  it("names the link from visible text", () => {
    render(<RibbonBuilderTrigger />);

    const link = screen.getByRole("link", { name: /Central de Fitas/ });
    expect(link).toHaveAccessibleName(/Iniciar Corte$/);
  });

  it("hides both decorative icons from assistive technology", () => {
    const { container } = render(<RibbonBuilderTrigger />);

    const icons = container.querySelectorAll("svg");
    expect(icons).toHaveLength(2);
    icons.forEach((icon) => {
      expect(icon.closest('[aria-hidden="true"]')).toBeInTheDocument();
    });
  });
});
