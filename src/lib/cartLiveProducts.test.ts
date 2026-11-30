import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDocsMock, whereMock, storeState, ensureMock } = vi.hoisted(() => {
  const storeState = { allProducts: [] as { id: string }[], error: null as string | null };
  return {
    storeState,
    getDocsMock: vi.fn(),
    whereMock: vi.fn((_f: unknown, _op: string, ids: string[]) => ({ ids })),
    ensureMock: vi.fn(async () => {}),
  };
});

vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  documentId: vi.fn(() => "__id__"),
  query: vi.fn((_c: unknown, w: { ids: string[] }) => w),
  where: whereMock,
  getDocs: getDocsMock,
}));
vi.mock("@/store/productStore", () => ({
  useProductStore: {
    getState: () => ({ ensureProducts: ensureMock, ...storeState }),
  },
}));

import { cartProductIds, fetchLiveCartProducts, IN_LIMIT } from "./cartLiveProducts";

const db: Record<string, Record<string, unknown>> = {};
const snap = (ids: string[]) => ({
  docs: ids.filter((id) => db[id]).map((id) => ({ id, data: () => db[id] })),
});

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(db)) delete db[k];
  storeState.allProducts = [];
  storeState.error = null;
  getDocsMock.mockImplementation(async (q: { ids: string[] }) => snap(q.ids));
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
    expect(ensureMock).not.toHaveBeenCalled();
  });

  it("divide em lotes de 30 (limite do `in`)", async () => {
    const ids = Array.from({ length: IN_LIMIT + 5 }, (_, i) => `p${i}`);
    for (const id of ids) db[id] = { name: id, price: 1 };
    const out = await fetchLiveCartProducts(ids);
    expect(out).toHaveLength(ids.length);
    expect(getDocsMock).toHaveBeenCalledTimes(2);
    expect(whereMock.mock.calls.map((c) => c[2].length)).toEqual([IN_LIMIT, 5]);
  });

  it("kit pronto só fica se o catálogo do cliente ainda o vende", async () => {
    db.a = { name: "A", price: 1 };
    db.kitOk = { name: "Kit ok", price: 50, type: "ASSEMBLED_KIT" };
    db.kitSemPeca = { name: "Kit sem peça", price: 50, type: "ASSEMBLED_KIT" };
    storeState.allProducts = [{ id: "a" }, { id: "kitOk" }];
    const out = await fetchLiveCartProducts(["a", "kitOk", "kitSemPeca"]);
    expect(ensureMock).toHaveBeenCalledTimes(1);
    expect(out.map((p) => p.id).sort()).toEqual(["a", "kitOk"]);
  });

  it("kit com o catálogo falhando: lança, e o carrinho segue sem conferir", async () => {
    db.kit = { name: "Kit", price: 50, type: "ASSEMBLED_KIT" };
    storeState.error = "Falha ao carregar produtos.";
    await expect(fetchLiveCartProducts(["kit"])).rejects.toThrow("Falha");
  });

  it("falha de rede lança para quem chamou decidir", async () => {
    getDocsMock.mockRejectedValueOnce(new Error("offline"));
    await expect(fetchLiveCartProducts(["a"])).rejects.toThrow("offline");
  });
});
