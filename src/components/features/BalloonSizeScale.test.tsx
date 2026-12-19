// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { BalloonSizeScale, FoilTextScale } from "./BalloonSizeScale";

describe("escala com a pessoa de 1,70 m (#344)", () => {
  it("permite focar a região rolável de comparação de tamanhos (#944)", () => {
    const { getByRole } = render(<BalloonSizeScale typeId="uniq" sizes={["16"]} />);
    const region = getByRole("region", { name: /Comparação de tamanhos de balão com uma pessoa de 1,70 m/ });
    expect(region.classList.contains("overflow-x-auto")).toBe(true);
    expect(region.tabIndex).toBe(0);
  });

  it("tamanho único (Linha Uniq) mostra a pessoa e um balão", () => {
    const { container } = render(<BalloonSizeScale typeId="uniq" sizes={["16"]} />);
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.textContent).toContain("1,70 m");
  });

  it("letras: uma imagem por letra, espaço separa as palavras", () => {
    const { container } = render(
      <FoilTextScale typeId="foil_numeros" size="40cm" text="ANA 15" hexes={["#d4a017"]} />,
    );
    // pessoa + A, N, A + 1, 5
    expect(container.querySelectorAll("img")).toHaveLength(6);
  });

  it("sem texto não mostra nada", () => {
    const { container } = render(
      <FoilTextScale typeId="foil_numeros" size="40cm" text="  " hexes={["#d4a017"]} />,
    );
    expect(container.innerHTML).toBe("");
  });
});
