// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { labels, line, pdf } from "@/test/noturnoPdf";
import NoturnoImportPage from "./page";

const { set, setDoc } = vi.hoisted(() => ({ set: vi.fn(), setDoc: vi.fn() }));
vi.mock("next/navigation", () => {
  const router = { push: vi.fn() };
  return { useRouter: () => router };
});
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_: unknown, notify: (user: object) => void) => {
    notify({ uid: "admin" });
    return () => {};
  },
}));
vi.mock("@/components/admin/SystemPasswordGate", () => ({
  useSystemToolsUnlocked: () => ({ unlocked: true }),
}));
vi.mock("@/store/categoryStore", () => ({
  useCategoryStore: (select: (state: object) => unknown) => select({ categories: [], subscribe: vi.fn() }),
}));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), doc: (_: unknown, col: string, id: string) => col + "/" + id,
  getDocs: async () => ({ docs: [] }),
  getDoc: async () => ({ exists: () => true, data: () => ({ types: [] }) }),
  Timestamp: { fromMillis: vi.fn() }, query: vi.fn(), where: vi.fn(),
  serverTimestamp: () => "agora", setDoc, writeBatch: () => ({ set, commit: vi.fn() }),
}));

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
  expect(set).toHaveBeenCalledWith("intake_items/0001234", expect.objectContaining({ unitCost: 1.27, stock: 3 }));
  expect(setDoc).toHaveBeenCalledWith("intake_meta/import", { lastDirectoryImportAt: "agora" }, { merge: true });
  expect(setDoc.mock.calls.map(([path]) => path)).not.toContain("settings/stockMeta");
  expect(setDoc.mock.calls.map(([path]) => path)).not.toContain("settings/balloonStock");
  expect(JSON.stringify(setDoc.mock.calls.filter(([path]) => !path.startsWith("intake_meta/")))).not.toContain("1.27");
});
