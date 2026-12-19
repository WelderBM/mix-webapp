// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { ShowMoreButton } from "./ShowMoreButton";

describe("ShowMoreButton", () => {
  it.each([
    { variant: "list", name: "Mostrar mais 8 (faltam 8)" },
    { variant: "options", name: "Ver todas as 20 opções" },
  ] as const)("$variant tem foco visível, anuncia a contagem e responde ao clique", ({ variant, name }) => {
    const onClick = vi.fn();
    const { getByRole, getByText } = render(
      <ShowMoreButton
        variant={variant}
        remaining={8}
        pageSize={12}
        shown={12}
        total={20}
        onClick={onClick}
      />
    );

    const button = getByRole("button", { name });
    expect(button).toHaveClass(
      "focus-visible:border-ring",
      "focus-visible:ring-ring/50",
      "focus-visible:ring-[3px]"
    );
    expect(getByText("Mostrando 12 de 20")).toHaveAttribute("aria-live", "polite");

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
