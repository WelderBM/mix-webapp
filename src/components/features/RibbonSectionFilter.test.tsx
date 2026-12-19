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

describe("RibbonSectionFilter (#948)", () => {
  function renderFilters() {
    render(
      <RibbonSectionFilter
        sizes={[
          { key: "38", label: "38mm", count: 12 },
          { key: "16", label: "16mm", count: 3 },
        ]}
        finishes={[
          { key: "lisa", label: "Lisa", count: 8 },
          { key: "glitter", label: "Glitter", count: 7 },
        ]}
        sizeTotal={15}
        finishTotal={15}
        size=""
        onSize={vi.fn()}
        finish=""
        onFinish={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
  }

  it("distingue os botões Todos pelo filtro mesmo com totais iguais", () => {
    renderFilters();
    expect(screen.getByRole("button", { name: "Todos (15), Tamanho" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Todos (15), Acabamento" })).toBeTruthy();
  });

  it("inclui o filtro após o valor e a contagem no nome acessível", () => {
    renderFilters();
    expect(screen.getByRole("button", { name: "38mm (12), Tamanho" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lisa (8), Acabamento" })).toBeTruthy();
  });
});
