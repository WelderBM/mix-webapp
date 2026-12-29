// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ScrollArea } from "./scroll-area";

describe("ScrollArea", () => {
  it("inclui o viewport na ordem de tabulação sem criar região sem nome", () => {
    const { container } = render(<ScrollArea>Conteúdo</ScrollArea>);
    const viewport = container.querySelector('[data-slot="scroll-area-viewport"]');

    expect(viewport).toHaveAttribute("tabindex", "0");
    expect(viewport).not.toHaveAttribute("role");
    expect(viewport).not.toHaveAttribute("aria-label");
  });

  it("nomeia a região focável e mantém as props do Root no contêiner", () => {
    const { getByRole, getByTestId } = render(
      <ScrollArea data-testid="root" viewportLabel="Lista de seções">
        Conteúdo
      </ScrollArea>,
    );
    const viewport = getByRole("region", { name: "Lista de seções" });

    expect(viewport).toHaveAttribute("data-slot", "scroll-area-viewport");
    expect(viewport).toHaveAttribute("tabindex", "0");
    expect(getByTestId("root")).toHaveAttribute("data-slot", "scroll-area");
    expect(getByTestId("root")).not.toHaveAttribute("viewportLabel");
  });
});
