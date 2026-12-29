// @vitest-environment happy-dom
import { onAuthStateChanged } from "firebase/auth";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { analyzeNoturnoRows } from "@/lib/intake/noturno";
import { labels, line, pdf } from "@/test/noturnoPdf";
import NoturnoImportPage from "./page";

const { set, setDoc, updateDoc, getDocs } = vi.hoisted(() => ({
  set: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  getDocs: vi.fn(),
}));
vi.mock("next/navigation", () => {
  const router = { push: vi.fn() };
  return { useRouter: () => router };
});
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: vi.fn((_: unknown, notify: (user: object) => void) => {
    notify({ uid: "admin" });
    return () => {};
  }),
}));
vi.mock("@/components/admin/SystemPasswordGate", () => ({
  useSystemToolsUnlocked: () => ({ unlocked: true }),
}));
vi.mock("@/store/categoryStore", () => ({
  useCategoryStore: (select: (state: object) => unknown) => select({ categories: [], subscribe: vi.fn() }),
}));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), doc: (_: unknown, col: string, id: string) => col + "/" + id,
  getDocs,
  getDoc: async () => ({ exists: () => true, data: () => ({ types: [] }) }),
  Timestamp: { fromMillis: vi.fn() }, query: vi.fn(), where: vi.fn(),
  serverTimestamp: () => "agora", setDoc, updateDoc, writeBatch: () => ({ set, commit: vi.fn() }),
}));

beforeEach(() => {
  set.mockReset();
  setDoc.mockReset();
  updateDoc.mockReset();
  getDocs.mockReset();
  getDocs.mockResolvedValue({ docs: [] });
});

it("aceita PDF, deduplica antes da prévia e só confirma a parte válida", async () => {
  const row = ["0001234", "", "LAÇO TESTE", "", "3,000", "1,27", "3,81"];
  const bytes = pdf(line(715, labels) + line(691, row) + line(679, row) +
    line(667, ["INVÁLIDO", ...row.slice(1)]) +
    line(643, ["QUANTIDADE DE PRODUTOS CADASTRADOS:", "3,00"]));
  const { container } = render(<NoturnoImportPage />);
  const input = container.querySelector('input[type="file"]')!;
  expect(input.getAttribute("accept")).toMatch(/pdf.*xlsx/);
  fireEvent.change(input, { target: { files: [new File([Uint8Array.from(bytes)], "teste.PDF")] } });
  expect(await screen.findByRole("alert", {}, { timeout: 15000 })).toHaveTextContent(/1 ocorrência.*Código inválido/);
  expect(set).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Importar 1 alterações"));
  expect(await screen.findByText(/Importação concluída/, {}, { timeout: 15000 })).toBeVisible();
  expect(set).toHaveBeenCalledTimes(1);
  expect(set).toHaveBeenCalledWith("intake_items/1234", expect.objectContaining({ sourceCode: "1234", unitCost: 1.27, stock: 3 }));
  expect(setDoc).toHaveBeenCalledWith("intake_meta/import", { lastDirectoryImportAt: "agora" }, { merge: true });
  expect(setDoc.mock.calls.map(([path]) => path)).not.toContain("settings/stockMeta");
  expect(setDoc.mock.calls.map(([path]) => path)).not.toContain("settings/balloonStock");
  expect(JSON.stringify(setDoc.mock.calls.filter(([path]) => !path.startsWith("intake_meta/")))).not.toContain("1.27");
});

it("PDF sem rodapé de total é tratado como parcial: não marca ausentes fora da importação nem esgota publicados", async () => {
  const [publishedItem] = analyzeNoturnoRows([
    { code: "9999", ref: null, description: "CAIXA PRESENTE PUBLICADA", brand: "TESTE", stock: 5, unitCost: 4 },
  ]);
  getDocs
    .mockResolvedValueOnce({
      docs: [{
        id: "9999",
        data: () => ({ ...publishedItem, id: "9999", status: "publicado", productId: "prod-9999", inLatestImport: true }),
      }],
    })
    .mockResolvedValue({ docs: [] });

  const row = ["0001234", "", "LAÇO TESTE", "", "3,000", "1,27", "3,81"];
  const bytes = pdf(line(715, labels) + line(691, row));
  const { container } = render(<NoturnoImportPage />);
  const input = container.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File([Uint8Array.from(bytes)], "parcial.pdf")] } });

  const alert = await screen.findByRole("alert", {}, { timeout: 15000 });
  expect(alert).toHaveTextContent(/Rodapé com o total de produtos não encontrado.*Importação parcial/);
  expect(screen.queryByText(/esgotados/)).toBeNull();

  fireEvent.click(screen.getByText("Importar 1 alterações"));
  expect(await screen.findByText(/Importação concluída/, {}, { timeout: 15000 })).toBeVisible();
  expect(updateDoc).not.toHaveBeenCalled();
  expect(set).toHaveBeenCalledTimes(1);
  expect(set).toHaveBeenCalledWith("intake_items/1234", expect.objectContaining({ sourceCode: "1234", inLatestImport: true }));
  expect(setDoc).toHaveBeenCalledWith("intake_meta/import", { lastDirectoryImportAt: "agora" }, { merge: true });
  expect(setDoc.mock.calls.map(([path]) => path)).not.toContain("settings/stockMeta");
  expect(setDoc.mock.calls.map(([path]) => path)).not.toContain("settings/balloonStock");
});

it("anuncia a verificação de acesso enquanto aguarda a autenticação", () => {
  vi.mocked(onAuthStateChanged).mockImplementationOnce(() => vi.fn());
  render(<NoturnoImportPage />);
  expect(screen.getByRole("status").textContent).toBe("Verificando seu acesso…");
});
