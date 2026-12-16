// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { RibbonSectionFilter } from "./RibbonSectionFilter";

afterEach(cleanup);

describe("RibbonSectionFilter (#687)", () => {
  it("usa placeholder curto para caber em 360px preservando label e dica completa", () => {
    const onQuery = vi.fn();
    render(
      <RibbonSectionFilter
        sizes={[]}
        finishes={[]}
        sizeTotal={1}
        finishTotal={1}
        size=""
        onSize={() => {}}
        finish=""
        onFinish={() => {}}
        query=""
        onQuery={onQuery}
      />,
    );

    const input = screen.getByRole("searchbox", { name: "Buscar fita" }) as HTMLInputElement;
    expect(input.placeholder).toBe("Buscar cor ou estampa");
    expect(input.title).toBe("Buscar cor ou estampa (ex.: rosa, xadrez)");

    fireEvent.change(input, { target: { value: "rosa" } });
    expect(onQuery).toHaveBeenCalledWith("rosa");
  });
});
