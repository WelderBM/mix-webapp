// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { getDocs } from "firebase/firestore";
import { analyzeNoturnoRows } from "@/lib/intake/noturno";
import { mergeIntake } from "@/lib/intake/merge";
import { applyWrites } from "@/lib/intake/summary";
import { Directory } from "./Directory";
import { partial, Preview } from "./Report";

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), doc: vi.fn(), getDocs: vi.fn(),
  getDoc: async () => ({ data: () => ({ lastImportedAt: { toDate: () => new Date(2026, 1, 2) } }) }),
}));

const source = { code: "0004321", ref: null, description: "LAÇO AZUL", brand: "TESTE", stock: 1234.5, unitCost: 17 };
const [item] = analyzeNoturnoRows([source]);
const existing = new Map([[item.sourceCode, { ...item, id: item.sourceCode, inLatestImport: true,
  status: "publicado" as const, productId: "site-id", price: 123 }]]);

it("consulta a fila sob demanda após reimportação, sem custo nem duplicação", async () => {
  const incoming = analyzeNoturnoRows([{ ...source, stock: 0 }]);
  const queue = applyWrites(existing, mergeIntake(existing, incoming).writes);
  expect(queue.size).toBe(1);
  expect(queue.get("4321")).toMatchObject({ price: 123, stock: 0 });
  expect(mergeIntake(queue, incoming).writes).toEqual([]);
  vi.mocked(getDocs).mockResolvedValue({ docs: [{ data: () => queue.get("4321") }] } as Awaited<ReturnType<typeof getDocs>>);
  render(<Directory />);
  expect(getDocs).not.toHaveBeenCalled();
  const loadButton = screen.getByRole("button", { name: "Consultar código ou nome" });
  expect(loadButton.className).toContain("h-11");
  fireEvent.click(loadButton);
  const input = await screen.findByRole("searchbox");
  expect(screen.getByText(/Última importação.*2026/)).toBeVisible();
  for (const value of ["azu lac", "432", "4321", "4321 azul", "0004321", "0004321 azul"]) {
    fireEvent.change(input, { target: { value } });
    expect(await screen.findByText(/4321 · LAÇO AZUL/)).toBeVisible();
    expect(screen.getByText(/TESTE · Estoque 0/)).toBeVisible();
    expect(screen.getByText(/publicado · Site site-id/)).toBeVisible();
    expect(screen.queryByText(/17/)).toBeNull();
  }
  expect(getDocs).toHaveBeenCalledTimes(1);
});

it("permite focar as regiões roláveis de rejeitadas e alterações por código", () => {
  const report = { source: "pdf" as const, parsed: 1, declaredTotal: 2, duplicates: 0,
    rejected: [{ page: 2, line: 5, reason: "Código inválido" }] };
  const incoming = analyzeNoturnoRows([{ ...source, stock: 0 }]);
  const { writes } = mergeIntake(existing, incoming, !partial(report));
  render(<Preview report={report} existing={existing} writes={writes} />);
  fireEvent.click(screen.getByText(/Conferir alterações/));
  for (const name of ["Linhas rejeitadas", "Alterações por código"]) {
    const region = screen.getByRole("region", { name });
    expect(within(region).getByRole("list")).toBeInTheDocument();
    expect(region.tabIndex).toBe(0);
    region.focus();
    expect(region).toHaveFocus();
  }
});

it("mostra divergência, página, motivo, diff formatado em pt-BR e acessibilidade sem remover ausentes", () => {
  const report = { source: "pdf" as const, parsed: 1, declaredTotal: 2, duplicates: 0,
    rejected: [{ page: 2, line: 5, reason: "Código inválido" }] };
  expect(mergeIntake(existing, [], !partial(report)).writes).toEqual([]);
  const incoming = analyzeNoturnoRows([{ ...source, unitCost: 21.5, stock: 0 }]);
  const { writes } = mergeIntake(existing, incoming, !partial(report));
  expect(writes[0].data).not.toHaveProperty("price");
  const { container } = render(<Preview report={report} existing={existing} writes={writes} />);
  expect(screen.getByRole("alert")).toHaveTextContent(/diverge.*Página 2, linha 5 · Código inválido/);
  const summary = screen.getByText(/Conferir alterações/);
  expect(summary.className).toContain("cursor-pointer");
  expect(summary.className).toMatch(/py-/);
  fireEvent.click(summary);
  const diffItem = container.querySelector("details ul li")!;
  expect(diffItem.className).toContain("break-words");
  expect(screen.getByText(/Custo unitário R\$\s*17,00 → R\$\s*21,50/)).toBeInTheDocument();
  expect(screen.getByText(/Estoque 1\.234,5 → 0/)).toBeInTheDocument();
});

it("trata PDF sem rodapé de total como parcial e mantém botão Mostrar mais com alvo h-11", () => {
  const pdfNoTotal = { source: "pdf" as const, parsed: 55, declaredTotal: undefined, duplicates: 0, rejected: [] };
  const xlsxNoTotal = { source: "xlsx" as const, parsed: 55, declaredTotal: undefined, duplicates: 0, rejected: [] };
  expect(partial(pdfNoTotal)).toBe(true);
  expect(partial(xlsxNoTotal)).toBe(false);

  const manyExisting = new Map(
    Array.from({ length: 55 }, (_, i) => {
      const id = String(1000 + i);
      const [analyzed] = analyzeNoturnoRows([{ ...source, code: id, stock: 5 }]);
      return [id, { ...analyzed, id, inLatestImport: true, status: "pendente" as const }] as const;
    }),
  );
  const manyWrites = Array.from({ length: 55 }, (_, i) => ({
    id: String(1000 + i),
    isNew: false,
    data: { stock: 10 },
  }));

  render(<Preview report={pdfNoTotal} existing={manyExisting} writes={manyWrites} />);
  expect(screen.getByRole("alert")).toHaveTextContent(/Rodapé com o total de produtos não encontrado.*Importação parcial/);
  fireEvent.click(screen.getByText(/Conferir alterações/));
  const moreButton = screen.getByRole("button", { name: "Mostrar mais alterações" });
  expect(moreButton.className).toContain("h-11");
  expect(screen.getAllByText(/Estoque 5 → 10/)).toHaveLength(50);
  fireEvent.click(moreButton);
  expect(screen.getAllByText(/Estoque 5 → 10/)).toHaveLength(55);
});
