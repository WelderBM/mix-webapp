// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Product } from "@/types";

type Store = Record<string, Record<string, unknown> | undefined>;

const h = vi.hoisted(() => ({
  intakeStore: {} as Record<string, Record<string, unknown> | undefined>,
  productStore: {} as Record<string, Record<string, unknown> | undefined>,
  updates: [] as Array<[string, unknown]>,
  getDocsFromServer: vi.fn(),
  runTransaction: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("sonner", () => ({ toast: h.toast }));
// Sem getDocs no mock de propósito: a leitura do Noturno tem de ir ao servidor.
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  documentId: vi.fn(() => "__name__"),
  where: vi.fn((_f: unknown, _op: unknown, codes: string[]) => ({ codes })),
  query: vi.fn((_c: unknown, w: { codes: string[] }) => w),
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  getDocsFromServer: h.getDocsFromServer,
  runTransaction: h.runTransaction,
}));

import { BalloonSizeMigration } from "./BalloonSizeMigration";

const serveIntake = async (q: { codes: string[] }) => ({
  forEach: (cb: (d: { id: string; data: () => unknown }) => void) =>
    q.codes
      .filter((c) => h.intakeStore[c] != null)
      .forEach((c) => cb({ id: c, data: () => h.intakeStore[c] })),
});

const runTx = async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
  fn({
    get: async (ref: { col: string; id: string }) => {
      const store: Store = ref.col === "products" ? h.productStore : h.intakeStore;
      const data = store[ref.id];
      return { id: ref.id, exists: () => data != null, data: () => data };
    },
    update: (ref: { id: string }, data: unknown) => {
      h.updates.push([ref.id, data]);
    },
  });

const balao = (id: string, name: string, sourceCode: string) =>
  ({ id, name, type: "STANDARD_ITEM", sourceCode }) as Product;

// Firestore "ao vivo" igual à lista que o admin recebeu.
const live = (products: Product[]) => {
  h.productStore = Object.fromEntries(products.map(({ id, ...rest }) => [id, rest]));
};

const openDialog = () => fireEvent.click(screen.getByRole("button", { name: /Tamanho dos publicados/ }));
const applyButton = () => screen.getByRole("button", { name: /Aplicar em|Gravando/ });

describe("BalloonSizeMigration (#455, revisão cruzada do #603)", () => {
  beforeEach(() => {
    h.intakeStore = {
      "10": { name: "BALAO CORACAO 40 CM VERMELHO", family: "BALAO" },
      "20": { name: "BALAO CORACAO 60 CM VERMELHO", family: "BALAO" },
    };
    h.productStore = {};
    h.updates = [];
    h.getDocsFromServer.mockReset().mockImplementation(serveIntake);
    h.runTransaction.mockReset().mockImplementation(runTx);
    Object.values(h.toast).forEach((f) => f.mockReset());
  });

  it("lista do cache (não confirmada) não mostra prévia, nem 'nenhum balão', nem Aplicar", async () => {
    const { rerender } = render(<BalloonSizeMigration products={[]} productsStatus="loading" />);
    openDialog();
    expect(await screen.findByText(/Conferindo a lista de produtos com o servidor/)).toBeTruthy();
    expect(screen.queryByText(/Nenhum balão para completar/)).toBeNull();
    expect((applyButton() as HTMLButtonElement).disabled).toBe(true);

    // Cache parcial chega com um produto: segue sem lista definitiva.
    const a = balao("a", "Balão A", "10");
    rerender(<BalloonSizeMigration products={[a]} productsStatus="loading" />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect((applyButton() as HTMLButtonElement).disabled).toBe(true);
    expect(h.getDocsFromServer).not.toHaveBeenCalled();

    // Servidor confirma: só então lê o Noturno e libera.
    rerender(<BalloonSizeMigration products={[a]} productsStatus="ready" />);
    expect(await screen.findByRole("checkbox", { name: /Balão A/ })).toBeTruthy();
    expect((applyButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("erro do listener de produtos bloqueia, antes e depois da prévia", async () => {
    const a = balao("a", "Balão A", "10");
    const { rerender } = render(<BalloonSizeMigration products={[a]} productsStatus="error" />);
    openDialog();
    expect((await screen.findByRole("alert")).textContent).toMatch(/Recarregue a página/);
    expect((applyButton() as HTMLButtonElement).disabled).toBe(true);

    rerender(<BalloonSizeMigration products={[a]} productsStatus="ready" />);
    await screen.findByRole("checkbox", { name: /Balão A/ });
    rerender(<BalloonSizeMigration products={[a]} productsStatus="error" />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Recarregue a página/);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect((applyButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("erro no 2º lote do Noturno bloqueia a prévia e o Aplicar", async () => {
    const products = Array.from({ length: 31 }, (_, i) => {
      const code = `c${i}`;
      h.intakeStore[code] = { name: "BALAO CORACAO 40 CM VERMELHO", family: "BALAO" };
      return balao(`p${i}`, `Balão ${i}`, code);
    });
    h.getDocsFromServer
      .mockReset()
      .mockImplementationOnce(serveIntake)
      .mockImplementationOnce(async () => {
        throw new Error("unavailable");
      });
    render(<BalloonSizeMigration products={products} productsStatus="ready" />);
    openDialog();
    expect((await screen.findByRole("alert")).textContent).toMatch(/Não consegui ler todos os nomes/);
    expect(h.getDocsFromServer).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect((applyButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("proposta que muda invalida a marcação (renomeado para 70 cm / outro código)", async () => {
    const a = balao("a", "Balão A", "10");
    const { rerender } = render(<BalloonSizeMigration products={[a]} productsStatus="ready" />);
    openDialog();
    const box = (await screen.findByRole("checkbox", { name: /Balão A/ })) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Marcar os seguros/ }));

    // Outra sessão renomeia: a proposta vira ambígua e sai desmarcada.
    rerender(<BalloonSizeMigration products={[balao("a", "Balão A 70 cm", "10")]} productsStatus="ready" />);
    await waitFor(() =>
      expect((screen.getByRole("checkbox", { name: /Balão A/ }) as HTMLInputElement).checked).toBe(false)
    );
    expect(screen.getByText(/nome atual traz outra medida \(70 cm\)/)).toBeTruthy();
    expect((applyButton() as HTMLButtonElement).disabled).toBe(true);

    // Volta exatamente à proposta aprovada: a marcação dela volta a valer.
    // Depois o código muda (40 cm → 60 cm, ainda "segura"): exige nova marcação.
    rerender(<BalloonSizeMigration products={[a]} productsStatus="ready" />);
    await waitFor(() =>
      expect((screen.getByRole("checkbox", { name: /Balão A/ }) as HTMLInputElement).checked).toBe(true)
    );
    rerender(<BalloonSizeMigration products={[balao("a", "Balão A", "20")]} productsStatus="ready" />);
    expect(await screen.findByText("60 cm")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: /Balão A/ }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(/A proposta mudou desde que você conferiu/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Aplicar em 0 balões/ })).toBeTruthy();
  });

  it("duplicidade que surge durante a gravação pula a linha pendente; botão mostra o progresso", async () => {
    const a = balao("a", "Balão A", "10");
    const b = balao("b", "Balão B", "20");
    live([a, b]);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    h.runTransaction.mockImplementationOnce(async (db: unknown, fn: (tx: unknown) => Promise<unknown>) => {
      await gate;
      return runTx(db, fn);
    });

    const { rerender } = render(<BalloonSizeMigration products={[a, b]} productsStatus="ready" />);
    openDialog();
    await screen.findByRole("checkbox", { name: /Balão B/ });
    const applyButton = screen.getByRole("button", { name: /Aplicar em 2 balões/ });
    expect(applyButton.getAttribute("aria-busy")).toBe("false");
    fireEvent.click(applyButton);
    const savingButton = await screen.findByRole("button", { name: /Gravando 0 de 2/ });
    expect(savingButton.getAttribute("aria-busy")).toBe("true");

    // Enquanto A grava, C entra com o mesmo código de B.
    const c = balao("c", "Balão C", "20");
    rerender(<BalloonSizeMigration products={[a, b, c]} productsStatus="ready" />);
    await waitFor(() =>
      expect((screen.getByRole("checkbox", { name: /Balão B/ }) as HTMLInputElement).checked).toBe(false)
    );
    await act(async () => {
      release();
    });

    await waitFor(() => expect(h.toast.warning).toHaveBeenCalled());
    expect(h.updates).toEqual([["a", { balloonSizeLabel: "40 cm" }]]);
    expect(h.runTransaction).toHaveBeenCalledTimes(1);
    expect(h.toast.warning.mock.calls[0][0]).toMatch(/1 gravado; 1 pulado/);
    expect((screen.getByRole("checkbox", { name: /Balão B/ }) as HTMLInputElement).checked).toBe(false);
  });

  it("mudança durante as leituras da transação é revalidada lá dentro e não grava (rodada 3)", async () => {
    const a = balao("a", "Balão A", "10");
    live([a]);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let readsStarted: () => void = () => {};
    const reading = new Promise<void>((r) => {
      readsStarted = r;
    });
    // A conferência de fora passa; a duplicidade chega com a transação já lendo.
    h.runTransaction.mockImplementationOnce(async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (ref: { col: string; id: string }) => {
          readsStarted();
          await gate;
          const store: Store = ref.col === "products" ? h.productStore : h.intakeStore;
          const data = store[ref.id];
          return { id: ref.id, exists: () => data != null, data: () => data };
        },
        update: (ref: { id: string }, data: unknown) => {
          h.updates.push([ref.id, data]);
        },
      })
    );

    const { rerender } = render(<BalloonSizeMigration products={[a]} productsStatus="ready" />);
    openDialog();
    await screen.findByRole("checkbox", { name: /Balão A/ });
    fireEvent.click(screen.getByRole("button", { name: /Aplicar em 1 balão/ }));
    await reading;

    const c = balao("c", "Balão C", "10");
    rerender(<BalloonSizeMigration products={[a, c]} productsStatus="ready" />);
    expect((await screen.findAllByText(/mesmo código do Noturno em mais de um produto/)).length).toBe(2);
    await act(async () => {
      release();
    });

    await waitFor(() => expect(h.toast.warning).toHaveBeenCalled());
    expect(h.updates).toEqual([]);
    expect(h.toast.warning.mock.calls[0][0]).toMatch(/Nenhum balão gravado: 1 pulado/);
  });

  it("lista que perde a confirmação durante a transação interrompe sem gravar (rodada 3)", async () => {
    const a = balao("a", "Balão A", "10");
    live([a]);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    h.runTransaction.mockImplementationOnce(async (db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
      runTx(db, async (tx) => {
        await gate;
        return fn(tx);
      })
    );

    const { rerender } = render(<BalloonSizeMigration products={[a]} productsStatus="ready" />);
    openDialog();
    await screen.findByRole("checkbox", { name: /Balão A/ });
    fireEvent.click(screen.getByRole("button", { name: /Aplicar em 1 balão/ }));
    expect(await screen.findByRole("button", { name: /Gravando 0 de 1/ })).toBeTruthy();

    // Escrita local pendente (ou cache) tira a lista do estado confirmado.
    rerender(<BalloonSizeMigration products={[a]} productsStatus="loading" />);
    await act(async () => {
      release();
    });

    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
    expect(h.updates).toEqual([]);
    expect(h.toast.error.mock.calls[0][0]).toMatch(/lista de produtos não estava confirmada/);
  });

  it("caminho feliz: grava pela transação e fecha", async () => {
    const a = balao("a", "Balão A", "10");
    live([a]);
    render(<BalloonSizeMigration products={[a]} productsStatus="ready" />);
    openDialog();
    await screen.findByRole("checkbox", { name: /Balão A/ });
    fireEvent.click(screen.getByRole("button", { name: /Aplicar em 1 balão/ }));
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("1 balão com tamanho na ficha."));
    expect(h.updates).toEqual([["a", { balloonSizeLabel: "40 cm" }]]);
  });

  it("caminho feliz com 2: o listener traz A já gravado entre as transações e B ainda grava (rodada 4)", async () => {
    const a = balao("a", "Balão A", "10");
    const b = balao("b", "Balão B", "20");
    live([a, b]);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    h.runTransaction
      .mockImplementationOnce(async (db: unknown, fn: (tx: unknown) => Promise<unknown>) => {
        const result = await runTx(db, fn);
        h.productStore.a = { ...h.productStore.a, balloonSizeLabel: "40 cm" };
        return result;
      })
      .mockImplementationOnce(async (db: unknown, fn: (tx: unknown) => Promise<unknown>) => {
        await gate;
        return runTx(db, fn);
      });

    const { rerender } = render(<BalloonSizeMigration products={[a, b]} productsStatus="ready" />);
    openDialog();
    await screen.findByRole("checkbox", { name: /Balão B/ });
    fireEvent.click(screen.getByRole("button", { name: /Aplicar em 2 balões/ }));
    expect(await screen.findByRole("button", { name: /Gravando 1 de 2/ })).toBeTruthy();

    // Snapshot do servidor com a 1ª gravação: A sai do plano, B continua igual.
    const aSaved = { ...a, balloonSizeLabel: "40 cm" } as Product;
    rerender(<BalloonSizeMigration products={[aSaved, b]} productsStatus="ready" />);
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: /Balão A/ })).toBeNull());
    await act(async () => {
      release();
    });

    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("2 balões com tamanho na ficha."));
    expect(h.updates).toEqual([
      ["a", { balloonSizeLabel: "40 cm" }],
      ["b", { balloonSizeLabel: "60 cm" }],
    ]);
    expect(h.toast.warning).not.toHaveBeenCalled();
    expect(h.toast.error).not.toHaveBeenCalled();
  });
});
