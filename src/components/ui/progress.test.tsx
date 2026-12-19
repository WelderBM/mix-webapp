// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Progress } from "./progress";

describe("Progress", () => {
  it("expõe o percentual e respeita a preferência por movimento reduzido", () => {
    const { getByRole } = render(
      <Progress value={40} aria-label="Progresso do kit" />
    );
    const bar = getByRole("progressbar", { name: "Progresso do kit" });

    expect(bar.getAttribute("aria-valuenow")).toBe("40");
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(bar.firstElementChild?.classList).toContain("motion-reduce:transition-none");
  });
});
