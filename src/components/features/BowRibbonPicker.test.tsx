// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/components/ui/SafeImage", () => ({ SafeImage: () => <img alt="Imagem do produto" /> }));

import { BowRibbonPicker } from "./BowRibbonPicker";

afterEach(cleanup);

const plastic = Array.from({ length: 25 }, (_, i) => ({
  id: `p${i}`,
  name: `Fita Maxi 32mm Select Cor ${i}`,
  type: "RIBBON",
  width: 32,
  category: "Fitas para laço",
  subcategory: "Lisa",
  ribbonInventory: { status: "ABERTO", remainingMeters: 50, totalRollMeters: 50 },
})) as never[];
const cetim = [
  { id: "c1", name: "Fita Cetim Vermelha", type: "RIBBON", width: 10, category: "Fitas", subcategory: "Cetim e tecido", ribbonInventory: { status: "ABERTO", remainingMeters: 10, totalRollMeters: 10 } },
] as never[];

describe("BowRibbonPicker (#436, #451)", () => {
  it("plásticas primeiro, 18 por vez, sem caixa de rolagem", () => {
    const { container } = render(<BowRibbonPicker ribbons={[...cetim, ...plastic]} selectedId="" onSelect={() => {}} />);
    const swatches = screen.getAllByRole("button", { pressed: false }).filter((b) => /Select Cor/.test(b.textContent ?? ""));
    expect(swatches).toHaveLength(18);
    expect(screen.getByRole("button", { name: /Mostrar mais 7/ })).toBeTruthy();
    expect(container.querySelector(".overflow-y-auto")).toBeNull();
  });

  it("outras fitas ficam recolhidas, com aviso de sob consulta", () => {
    render(<BowRibbonPicker ribbons={[...cetim, ...plastic]} selectedId="" onSelect={() => {}} />);
    const details = screen.getByText("Ver outras fitas").closest("details");
    expect(details?.open).toBe(false);
    expect(screen.getByText(/sob consulta: confirmamos pelo WhatsApp/)).toBeTruthy();
  });

  it("escolher a fita avisa o montador; a escolhida fica visível além do corte", () => {
    const onSelect = vi.fn();
    render(<BowRibbonPicker ribbons={plastic} selectedId="p24" onSelect={onSelect} />);
    expect(screen.getByRole("button", { pressed: true }).textContent).toContain("Cor 24");
    fireEvent.click(screen.getByRole("button", { name: "Fita Maxi 32mm Select Cor 3" }));
    expect(onSelect).toHaveBeenCalledWith("p3");
  });

  it("anuncia quando a busca não encontra fitas", () => {
    render(<BowRibbonPicker ribbons={plastic} selectedId="" onSelect={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Buscar fita/), { target: { value: "inexistente" } });
    expect(screen.getByRole("status").textContent).toBe("Nenhuma fita com esse filtro.");
  });

  it("outra fita escolhida abre o grupo recolhido", () => {
    render(<BowRibbonPicker ribbons={[...cetim, ...plastic]} selectedId="c1" onSelect={() => {}} />);
    expect(screen.getByText("Ver outras fitas").closest("details")?.open).toBe(true);
  });
});
