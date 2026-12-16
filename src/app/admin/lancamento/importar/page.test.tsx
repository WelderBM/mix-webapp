// @vitest-environment happy-dom
import { onAuthStateChanged } from "firebase/auth";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { strToU8, zipSync } from "fflate";
import { analyzeNoturnoRows } from "@/lib/intake/noturno";
import { labels, line, pdf } from "@/test/noturnoPdf";
import NoturnoImportPage from "./page";

const { set, setDoc, updateDoc, getDocs, getDoc } = vi.hoisted(() => ({
  set: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  getDocs: vi.fn(),
  getDoc: vi.fn(),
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
  getDoc,
  Timestamp: { fromMillis: vi.fn() }, query: vi.fn(), where: vi.fn(),
  serverTimestamp: () => "agora", setDoc, updateDoc, writeBatch: () => ({ set, commit: vi.fn() }),
}));

beforeEach(() => {
  set.mockReset();
  setDoc.mockReset();
  updateDoc.mockReset();
  getDocs.mockReset();
  getDocs.mockResolvedValue({ docs: [] });
  getDoc.mockReset();
  getDoc.mockResolvedValue({ exists: () => true, data: () => ({ types: [] }) });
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

const BALLOON_CONFIG = {
  allColors: ["Verde Folha", "Azul Turquesa Candy"],
  types: [
    {
      id: "simples",
      name: "Liso",
      brand: "SAO ROQUE",
      sizes: [{ size: "9", unitsPerPackage: 50, price: 1 }],
      colors: ["Verde Folha"],
    },
    {
      id: "foil_numeros",
      name: "Números & Letras",
      sizes: [{ size: "40cm", unitsPerPackage: 1, price: 5 }],
      colors: ["Azul Turquesa Candy"],
    },
  ],
};

function makeXlsx(rows: (string | number | null)[][]): Uint8Array {
  const xmlRows = rows
    .map((cells, rIdx) => {
      const r = rIdx + 1;
      const xmlCells = cells
        .map((val, cIdx) => {
          if (val == null) return "";
          const col = String.fromCharCode(65 + cIdx);
          if (typeof val === "number") return `<c r="${col}${r}"><v>${val}</v></c>`;
          return `<c r="${col}${r}" t="inlineStr"><is><t>${val}</t></is></c>`;
        })
        .join("");
      return `<row r="${r}">${xmlCells}</row>`;
    })
    .join("");
  return zipSync({
    "xl/worksheets/sheet1.xml": strToU8(
      `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xmlRows}</sheetData></worksheet>`,
    ),
  });
}

it("PDF sobre Excel com nome cortado não grava balloonStock nem taxonomia com nome cortado (#777)", async () => {
  const fullLatex = "BALAO LISO 9 ART LATEX BASIC C/50 VERDE FOLHA";
  const cutLatex = fullLatex.slice(0, 44);
  const fullFoil = "BALAO METALIZADO 16 40CM AZUL TURQUESA CANDY 0";
  const cutFoil = fullFoil.slice(0, 44);
  const fullPaper = "PAPEL DECORATIVO ESTAMPADO VARIAS CORES 50CM SEDA";
  const cutPaper = fullPaper.slice(0, 44);

  const [latexItem, foilItem, paperItem] = analyzeNoturnoRows([
    { code: "1001", ref: null, description: fullLatex, brand: "SAO ROQUE", stock: 5, unitCost: 2 },
    { code: "1002", ref: null, description: fullFoil, brand: "GATE", stock: 3, unitCost: 4 },
    { code: "1003", ref: null, description: fullPaper, brand: "TESTE", stock: 4, unitCost: 1.5 },
  ]);

  getDoc.mockResolvedValue({ exists: () => true, data: () => BALLOON_CONFIG });
  getDocs
    .mockResolvedValueOnce({
      docs: [
        { id: "1001", data: () => ({ ...latexItem, id: "1001", status: "catalogo", catalogChecked: true, inLatestImport: true }) },
        { id: "1002", data: () => ({ ...foilItem, id: "1002", status: "pendente", catalogChecked: true, inLatestImport: true }) },
        { id: "1003", data: () => ({ ...paperItem, id: "1003", status: "pendente", inLatestImport: true }) },
      ],
    })
    .mockResolvedValue({ docs: [] });

  const bytes = pdf(
    line(715, labels) +
      line(691, ["0001001", "", cutLatex, "SAO ROQUE", "12,000", "2,00", "24,00"]) +
      line(679, ["0001002", "", cutFoil, "GATE", "7,000", "4,00", "28,00"]) +
      line(667, ["0001003", "", cutPaper, "TESTE", "9,000", "1,50", "13,50"]) +
      line(643, ["QUANTIDADE DE PRODUTOS CADASTRADOS:", "3,00"]),
  );

  const { container } = render(<NoturnoImportPage />);
  const input = container.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File([Uint8Array.from(bytes)], "noturno.pdf")] } });

  expect(await screen.findByText(/Balões × catálogo do site/, {}, { timeout: 15000 })).toBeVisible();
  expect(screen.queryByDisplayValue("Verde Folh")).toBeNull();
  expect(screen.getByText(/Seda \(1\)/)).toBeVisible();
  expect(screen.queryByText(/Balões personalizados/)).toBeNull();
  expect(screen.queryByText(/Sem subcategoria/)).toBeNull();
  expect(screen.getByText(fullPaper)).toBeVisible();

  const createButton = screen.getByRole("button", { name: "Criar o que falta no site" });
  fireEvent.click(createButton);
  await waitFor(() => {
    expect(setDoc).toHaveBeenCalledWith(
      expect.stringMatching(/^categories\//),
      expect.objectContaining({
        name: "Papéis",
        subcategories: [expect.objectContaining({ name: "Seda" })],
      }),
      { merge: false },
    );
    expect(createButton).not.toBeDisabled();
  });
  const categoryWrites = setDoc.mock.calls.filter(([path]) => String(path).startsWith("categories/"));
  expect(categoryWrites).toHaveLength(1);
  expect(JSON.stringify(categoryWrites)).not.toContain("Balões personalizados");

  fireEvent.click(screen.getByText("Importar 3 alterações"));
  expect(await screen.findByText(/Importação concluída/, {}, { timeout: 15000 })).toBeVisible();

  const balloonStockCall = setDoc.mock.calls.find(([path]) => path === "settings/balloonStock");
  expect(balloonStockCall).toBeDefined();
  expect(balloonStockCall![1]).toEqual({
    stock: {
      simples: { "9": { "Verde Folha": 12 } },
      foil_numeros: { "40cm": { "Azul Turquesa Candy": 7 } },
    },
    chars: {
      "40cm": { "Azul Turquesa Candy": { "0": 7 } },
    },
    updatedAt: "agora",
  });
  expect(JSON.stringify(balloonStockCall![1])).not.toContain("Verde Folh\"");
});

it("mantém o fluxo Excel gravando balloonStock e taxonomia normalmente (#777)", async () => {
  const fullLatex = "BALAO LISO 9 ART LATEX BASIC C/50 VERDE FOLHA";
  const fullPaper = "PAPEL DECORATIVO ESTAMPADO VARIAS CORES 50CM SEDA";
  getDoc.mockResolvedValue({ exists: () => true, data: () => BALLOON_CONFIG });

  const xlsxBytes = makeXlsx([
    ["ID_PRODUTO", "REFORIGINAL", "DESCRICAO", "MARCA", "ESTOQUE", "CUSTOBASE"],
    [2001, null, fullLatex, "SAO ROQUE", 8, 2],
    [2002, null, fullPaper, "TESTE", 3, 1.5],
  ]);

  const { container } = render(<NoturnoImportPage />);
  const input = container.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File([Uint8Array.from(xlsxBytes)], "noturno.xlsx")] } });

  expect(await screen.findByText(/Balões × catálogo do site/, {}, { timeout: 15000 })).toBeVisible();
  expect(screen.getByText(/Seda \(1\)/)).toBeVisible();

  const createButton = screen.getByRole("button", { name: "Criar o que falta no site" });
  fireEvent.click(createButton);
  await waitFor(() => {
    expect(setDoc).toHaveBeenCalledWith(
      expect.stringMatching(/^categories\//),
      expect.objectContaining({
        name: "Papéis",
        subcategories: [expect.objectContaining({ name: "Seda" })],
      }),
      { merge: false },
    );
    expect(createButton).not.toBeDisabled();
  });

  fireEvent.click(screen.getByText("Importar 2 alterações"));
  expect(await screen.findByText(/Importação concluída/, {}, { timeout: 15000 })).toBeVisible();

  expect(setDoc).toHaveBeenCalledWith("settings/balloonStock", {
    stock: { simples: { "9": { "Verde Folha": 8 } } },
    chars: {},
    updatedAt: "agora",
  });
});
