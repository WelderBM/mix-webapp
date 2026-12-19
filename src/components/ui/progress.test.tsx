// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Progress } from "./progress";

describe("Progress", () => {
  it("expõe o percentual atual e os limites da barra para leitores de tela", () => {
    const { getByRole } = render(<Progress value={40} />);
    const barra = getByRole("progressbar");

    expect(barra).toHaveAttribute("aria-valuenow", "40");
    expect(barra).toHaveAttribute("aria-valuemin", "0");
    expect(barra).toHaveAttribute("aria-valuemax", "100");
    expect(barra.firstElementChild).toHaveClass("motion-reduce:transition-none");
  });
});
