// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { searchImages } from "@/lib/imageSearch/client";
import { RibbonLinesFromNoturno } from "./RibbonLinesFromNoturno";

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  getDocs: async () => ({
    docs: [
      "FITA PLASTICA LISTRADA OURO 18MMX25M",
      "FITA PLASTICA NACARADA OURO 18MMX25M",
      "FITA PLASTICA AZUL 25M",
    ].map((name) => ({
      id: name,
      data: () => ({
        family: "FITA", suggestedType: "RIBBON", status: "pendente", stock: 2,
        brand: "CROMUS", name,
      }),
    })),
  }),
}));
vi.mock("@/lib/imageSearch/client", () => ({
  imageSearchEnabled: async () => true,
  searchImages: vi.fn(async () => []),
}));

beforeEach(() => vi.clearAllMocks());

it("anuncia a leitura das fitas enquanto a consulta está pendente", async () => {
  render(<RibbonLinesFromNoturno open onOpenChange={() => {}} />);
  expect(screen.getByRole("status").textContent).toContain("Lendo as fitas do Noturno…");
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
});

it.each([
  ["Cromus Listrada Ouro", null],
  ["Cromus Nacarada Ouro", null],
  ["Cromus Listrada Ouro", "Cromus Ouro"],
])("busca a foto da variedade %s (edição: %s)", async (nome, editado) => {
  render(<RibbonLinesFromNoturno open onOpenChange={() => {}} />);
  expect(await screen.findByText("18mm × 25m · Listrada / Nacarada")).toBeVisible();
  expect(screen.getByText("2 cores · 4 rolos em estoque")).toBeVisible();
  expect(screen.getByDisplayValue("12,00")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Cores \(2 de 2\)/ }));
  if (editado != null) fireEvent.change(screen.getByDisplayValue(nome), { target: { value: editado } });
  fireEvent.click(screen.getByRole("button", { name: `Buscar foto: ${editado ?? nome}` }));

  const esperado = `fita 18mm × 25m ${editado ?? nome}`;
  expect(screen.getByRole("searchbox")).toHaveValue(esperado);
  expect(searchImages).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
  await waitFor(() => expect(searchImages).toHaveBeenCalledWith(esperado));
});

it("omite largura e acabamento ausentes no item do Noturno", async () => {
  render(<RibbonLinesFromNoturno open onOpenChange={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: /Cores \(1 de 1\)/ }));
  fireEvent.click(screen.getByRole("button", { name: "Buscar foto: Cromus Azul" }));
  expect(screen.getByRole("searchbox")).toHaveValue("fita 25m Cromus Azul");
});
