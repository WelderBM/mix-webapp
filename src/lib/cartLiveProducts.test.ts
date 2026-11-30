import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDocsMock, whereMock } = vi.hoisted(() => ({
  getDocsMock: vi.fn(),
  whereMock: vi.fn((_f: unknown, _op: string, ids: string[]) => ({ ids })),
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name) => name),
  documentId: vi.fn(() => "__id__"),
  query: vi.fn((table, filter: { ids: string[] }) => ({ table, ...filter })),
  where: whereMock,
  getDocs: getDocsMock,
}));

import { cartProductIds, fetchLiveCartProducts } from "./cartLiveProducts";
import { DOCUMENT_ID_IN_LIMIT } from "./liveKitProducts";

const db: Record<string, Record<string, unknown>> = {};
const recipes: typeof db = {};
const snap = (rows: typeof db, ids: string[]) => ({
  docs: ids.filter((id) => rows[id]).map((id) => ({ id, data: () => rows[id] })),
});

beforeEach(() => {
  vi.clearAllMocks();
  for (const table of [db, recipes]) for (const id of Object.keys(table)) delete table[id];
  getDocsMock.mockImplementation(async (q: { table: string; ids: string[] }) =>
    snap(q.table === "kit_recipes" ? recipes : db, q.ids),
  );
});

describe("cartProductIds", () => {
  it("só itens SIMPLE, sem repetição e em ordem estável", () => {
    const items = [
      { type: "SIMPLE", product: { id: "b" } },
      { type: "CUSTOM_RIBBON", product: { id: "laco" } },
      { type: "SIMPLE", product: { id: "a" } },
      { type: "SIMPLE", product: { id: "b" } },
      { type: "SIMPLE" },
    ];
    expect(cartProductIds(items as never)).toEqual(["a", "b"]);
  });
});

describe("fetchLiveCartProducts (#399)", () => {
  it("sem ids não lê nada", async () => {
    expect(await fetchLiveCartProducts([])).toEqual([]);
    expect(getDocsMock).not.toHaveBeenCalled();
  });

  it("lê só os ids pedidos e tira produto desativado ou apagado", async () => {
    db.a = { name: "A", price: 1 };
    db.b = { name: "B", price: 2, disabled: true };
    const out = await fetchLiveCartProducts(["a", "b", "sumiu"]);
    expect(out.map((p) => p.id)).toEqual(["a"]);
    expect(whereMock).toHaveBeenCalledWith("__id__", "in", ["a", "b", "sumiu"]);
    expect(getDocsMock).toHaveBeenCalledTimes(1);
  });

  it("divide em lotes de 30 (limite do `in`)", async () => {
    const ids = Array.from({ length: DOCUMENT_ID_IN_LIMIT + 5 }, (_, i) => `p${i}`);
    for (const id of ids) db[id] = { name: id, price: 1 };
    const out = await fetchLiveCartProducts(ids);
    expect(out).toHaveLength(ids.length);
    expect(getDocsMock).toHaveBeenCalledTimes(2);
    expect(whereMock.mock.calls.map((c) => c[2].length)).toEqual([DOCUMENT_ID_IN_LIMIT, 5]);
  });

  it("kit pronto consulta só suas receitas e peças, reaproveitando produtos já lidos", async () => {
    db.a = { name: "A", price: 1 };
    db.filler = { name: "Enchimento", price: 2 };
    db.kitOk = { name: "Kit ok", price: 50, type: "ASSEMBLED_KIT", recipeId: "ok" };
    db.kitSemPeca = { name: "Kit sem peça", price: 50, type: "ASSEMBLED_KIT", recipeId: "falta" };
    const ribbon = { type: "RIBBON_SERVICE", componentId: "decoracao" };
    recipes.ok = { components: [ribbon, { required: true, type: "BASE", componentId: "a" }, {
      required: true, type: "FILLER", componentId: "filler",
    }] };
    recipes.falta = { components: [ribbon, { required: true, type: "BASE", componentId: "apagado" }] };
    const out = await fetchLiveCartProducts(["a", "kitOk", "kitSemPeca"]);
    expect(out.map((p) => p.id).sort()).toEqual(["a", "kitOk"]);
    expect(getDocsMock.mock.calls.map(([request]) => request)).toEqual([
      { table: "products", ids: ["a", "kitOk", "kitSemPeca"] },
      { table: "kit_recipes", ids: ["ok", "falta"] },
      { table: "products", ids: ["filler", "apagado"] },
    ]);
  });

  it("falha na leitura da receita propaga erro ao carrinho", async () => {
    db.kit = { name: "Kit", price: 50, type: "ASSEMBLED_KIT", recipeId: "receita" };
    getDocsMock.mockResolvedValueOnce(snap(db, ["kit"])).mockRejectedValueOnce(new Error("offline"));
    await expect(fetchLiveCartProducts(["kit"])).rejects.toThrow("offline");
  });

  it("falha de rede lança para quem chamou decidir", async () => {
    getDocsMock.mockRejectedValueOnce(new Error("offline"));
    await expect(fetchLiveCartProducts(["a"])).rejects.toThrow("offline");
  });
});
