// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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

const source = { code: "0004321", ref: null, description: "LAÇO AZUL", brand: "TESTE", stock: 3, unitCost: 17 };
const [item] = analyzeNoturnoRows([source]);
const existing = new Map([[source.code, { ...item, id: source.code, inLatestImport: true,
  status: "publicado" as const, productId: "site-id", price: 123 }]]);

it("consulta a fila sob demanda após reimportação, sem custo nem duplicação", async () => {
  const incoming = analyzeNoturnoRows([{ ...source, stock: 0 }]);
  const queue = applyWrites(existing, mergeIntake(existing, incoming).writes);
  expect(queue.size).toBe(1);
  expect(queue.get(source.code)).toMatchObject({ price: 123, stock: 0 });
  expect(mergeIntake(queue, incoming).writes).toEqual([]);
  vi.mocked(getDocs).mockResolvedValue({ docs: [{ data: () => queue.get(source.code) }] } as Awaited<ReturnType<typeof getDocs>>);
  render(<Directory />);
  expect(getDocs).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Consultar código ou nome"));
  const input = await screen.findByRole("searchbox");
  expect(screen.getByText(/Última importação.*2026/)).toBeVisible();
  for (const value of ["azu lac", "432", "0004321"]) {
    fireEvent.change(input, { target: { value } });
    expect(await screen.findByText(/0004321 · LAÇO AZUL/)).toBeVisible();
    expect(screen.getByText(/TESTE · Estoque 0/)).toBeVisible();
    expect(screen.getByText(/publicado · Site site-id/)).toBeVisible();
    expect(screen.queryByText(/17/)).toBeNull();
  }
  expect(getDocs).toHaveBeenCalledTimes(1);
});

it("mostra divergência, página, motivo e diff sem remover ausentes", () => {
  const report = { parsed: 1, declaredTotal: 2, duplicates: 0,
    rejected: [{ page: 2, line: 5, reason: "Código inválido" }] };
  expect(mergeIntake(existing, [], !partial(report)).writes).toEqual([]);
  const incoming = analyzeNoturnoRows([{ ...source, unitCost: 21, stock: 0 }]);
  const { writes } = mergeIntake(existing, incoming, !partial(report));
  expect(writes[0].data).not.toHaveProperty("price");
  render(<Preview report={report} existing={existing} writes={writes} />);
  expect(screen.getByRole("alert")).toHaveTextContent(/diverge.*Página 2, linha 5 · Código inválido/);
  fireEvent.click(screen.getByText(/Conferir alterações/));
  expect(screen.getByText(/Custo unitário 17 → 21/)).toBeInTheDocument();
  expect(screen.getByText(/Estoque 3 → 0/)).toBeInTheDocument();
});
