// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import SobrePage from "./page";

describe("SobrePage", () => {
  it("mostra fatos conhecidos da loja e o aviso de marcas de terceiros", () => {
    render(<SobrePage />);
    expect(
      screen.getByRole("heading", { level: 1, name: /Sobre a Mix Novidades/i })
    ).toBeTruthy();
    expect(screen.getByText(/22 anos/)).toBeTruthy();
    expect(screen.getByText(/Rua Pedro Aldemar Bantim, 945/)).toBeTruthy();
    expect(screen.getByText(/69314-543/)).toBeTruthy();
    expect(screen.getByText(/\+55 95 98424-4194/)).toBeTruthy();
    expect(screen.getByText(/Seg a Sáb: 08:00 às 19:00/)).toBeTruthy();
    expect(screen.getByText(/Domingo: 09:00 às 13:00/)).toBeTruthy();
    expect(
      screen.getByText(/sem afiliação, patrocínio ou endosso oficial/i)
    ).toBeTruthy();
    expect(screen.getByText(/loja de família/i)).toBeTruthy();
    expect(screen.getByText(/Welder, é quem cuida da divulgação/i)).toBeTruthy();
    // CNPJ e razão social confirmados pelo Welder em 11/12/2026.
    expect(screen.getByText(/F Rocha Barroso/)).toBeTruthy();
    expect(screen.getByText(/05\.796\.063\/0001-10/)).toBeTruthy();
  });
});
