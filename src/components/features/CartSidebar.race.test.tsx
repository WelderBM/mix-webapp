// @vitest-environment happy-dom
// Corridas do checkout (item 5) com o STORE REAL: validação, itens e total
// do pedido precisam sair do estado depois da espera, e o pedido nunca é
// gravado por valor maior que o mostrado no clique.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { toast } from "sonner";
import { CartSidebar } from "./CartSidebar";
import { useCartStore } from "@/store/cartStore";

const { addDocMock } = vi.hoisted(() => ({
  addDocMock: vi.fn(async (_ref: unknown, _data: any) => ({ id: "order-race1" })),
}));
vi.mock("firebase/firestore", async () => {
  const actual = await vi.importActual("firebase/firestore");
  return {
    ...actual,
    collection: vi.fn(() => ({})),
    addDoc: addDocMock,
    doc: vi.fn(),
    getDoc: vi.fn(async () => ({ exists: () => false })),
  };
});

// Cada leitura do catálogo fica pendente até o teste resolver/rejeitar, na
// ordem em que foram pedidas.
type Deferred = { resolve: (v: any[]) => void; reject: (e: unknown) => void };
const { pending, fetchLiveMock } = vi.hoisted(() => {
  const pending: Deferred[] = [];
  return {
    pending,
    fetchLiveMock: vi.fn(
      (_ids: string[]) =>
        new Promise<any[]>((resolve, reject) => {
          pending.push({ resolve, reject });
        })
    ),
  };
});
vi.mock("@/lib/cartLiveProducts", () => ({
  cartProductIds: (items: any[]) =>
    [...new Set(items.filter((i) => i.type === "SIMPLE" && i.product?.id).map((i) => i.product.id))].sort(),
  fetchLiveCartProducts: fetchLiveMock,
}));

window.HTMLElement.prototype.scrollIntoView = vi.fn();
if (!window.HTMLElement.prototype.hasPointerCapture) {
  window.HTMLElement.prototype.hasPointerCapture = vi.fn(() => false) as any;
}

const prodA = { id: "prod-a", name: "Balão Azul", price: 15, type: "STANDARD_ITEM", category: "x", unit: "un", inStock: true, disabled: false };
const prodB = { id: "prod-b", name: "Cesta Média", price: 60, type: "STANDARD_ITEM", category: "x", unit: "un", inStock: true, disabled: false };
const prodC = { id: "prod-c", name: "Vela", price: 10, type: "STANDARD_ITEM", category: "x", unit: "un", inStock: true, disabled: false };
const line = (id: string, product: any, quantity = 1) =>
  ({ cartId: id, type: "SIMPLE", quantity, product }) as any;

function fillContact() {
  fireEvent.change(screen.getByPlaceholderText("Digite seu nome"), {
    target: { value: "Maria Silva" },
  });
  fireEvent.change(screen.getByPlaceholderText("(99) 99999-9999"), {
    target: { value: "95999998888" },
  });
}

function shownTotal(): string {
  return screen.getByText("Total").nextElementSibling?.textContent ?? "";
}

async function settle(n: number, how: "resolve" | "reject", value: any[] = []) {
  await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(n));
  await act(async () => {
    if (how === "resolve") pending[n - 1].resolve(value);
    else pending[n - 1].reject(new Error("rede"));
  });
}

describe("CartSidebar — corridas do checkout com o store real (item 5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pending.length = 0;
    localStorage.clear();
    useCartStore.setState({ items: [], isCartOpen: true, knownLive: {} });
  });

  it("B1: abertura confirma esgotado DURANTE o checkout e as releituras falham → zero addDoc", async () => {
    useCartStore.setState({ items: [line("a", prodA), line("b", prodB)] });
    render(<CartSidebar />);
    // 1) leitura da abertura pendente
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    // 2) cliente finaliza → 1ª leitura do checkout pendente
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    // 3) a abertura confirma o esgotado
    await settle(1, "resolve", [prodA, { ...prodB, inStock: false }]);
    // 4) as duas leituras do checkout falham
    await settle(2, "reject");
    await settle(3, "reject");

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("esgotado"))
    );
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("mesma ordem com tudo em estoque: grava os 2 itens com total 75", async () => {
    useCartStore.setState({ items: [line("a", prodA), line("b", prodB)] });
    render(<CartSidebar />);
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    await settle(1, "resolve", [prodA, prodB]);
    await settle(2, "reject");
    await settle(3, "reject");

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    const payload = addDocMock.mock.calls[0][1];
    expect(payload.items.map((i: any) => i.cartId)).toEqual(["a", "b"]);
    expect(payload.total).toBe(75);
  });

  it("item removido durante a espera: fica fora do pedido e do total (sem reconfirmação)", async () => {
    useCartStore.setState({ items: [line("a", prodA), line("b", prodB)] });
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    act(() => useCartStore.getState().removeItem("b"));
    await settle(2, "resolve", [prodA, prodB]);

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    const payload = addDocMock.mock.calls[0][1];
    expect(payload.items.map((i: any) => i.cartId)).toEqual(["a"]);
    expect(payload.total).toBe(15);
  });

  it("reposição: linha indisponível volta na releitura → não grava, total atualiza; 2º clique grava 75", async () => {
    useCartStore.setState({
      items: [line("a", prodA), line("b", prodB)],
      knownLive: { "prod-b": { ...prodB, inStock: false } as any },
    });
    render(<CartSidebar />);
    expect(shownTotal()).toMatch(/15,00/);
    const finish = () => screen.getByText("Finalizar Pedido").closest("button")!;
    expect(finish().getAttribute("aria-disabled")).toBe("true");

    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    // leitura da abertura (1) segue pendente; a do checkout (2) confirma reposição
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    await settle(2, "resolve", [prodA, prodB]);

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("voltou a ficar disponível"))
    );
    expect(addDocMock).not.toHaveBeenCalled();
    expect(shownTotal()).toMatch(/75,00/);
    expect(finish().getAttribute("aria-disabled")).toBeNull();

    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await settle(3, "resolve", [prodA, prodB]);
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    const payload = addDocMock.mock.calls[0][1];
    expect(payload.items).toHaveLength(2);
    expect(payload.total).toBe(75);
  });

  it("reposição não confirmada: esgotado segue barrando, sem aviso de reposição", async () => {
    useCartStore.setState({
      items: [line("a", prodA), line("b", prodB)],
      knownLive: { "prod-b": { ...prodB, inStock: false } as any },
    });
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    await settle(2, "resolve", [prodA, { ...prodB, inStock: false }]);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("esgotado"))
    );
    expect(toast.warning).not.toHaveBeenCalled();
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("quantidade aumentada durante a revalidação → não grava, total atualiza; 2º clique grava 30", async () => {
    useCartStore.setState({ items: [line("a", prodA)] });
    render(<CartSidebar />);
    expect(shownTotal()).toMatch(/15,00/);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    act(() => useCartStore.getState().updateQuantity("a", 2));
    await settle(2, "resolve", [prodA]);

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("total do pedido mudou"))
    );
    expect(addDocMock).not.toHaveBeenCalled();
    expect(shownTotal()).toMatch(/30,00/);

    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await settle(3, "resolve", [prodA]);
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    expect(addDocMock.mock.calls[0][1].total).toBe(30);
  });

  it("linha adicionada durante a revalidação → não grava; 2º clique grava com a linha nova", async () => {
    useCartStore.setState({ items: [line("a", prodA)] });
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    act(() => {
      useCartStore.getState().addItem(line("c", prodC));
    });
    await settle(2, "resolve", [prodA]);

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("total do pedido mudou"))
    );
    expect(addDocMock).not.toHaveBeenCalled();
    expect(shownTotal()).toMatch(/25,00/);

    fireEvent.click(screen.getByText("Finalizar Pedido"));
    // os ids mudaram: a abertura relê (pendente) e o checkout lê de novo
    await waitFor(() => expect(fetchLiveMock.mock.calls.length).toBeGreaterThanOrEqual(4));
    const last = pending.length;
    await settle(last, "resolve", [prodA, prodC]);
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    const payload = addDocMock.mock.calls[0][1];
    expect(payload.items.map((i: any) => i.cartId)).toEqual(["a", "c"]);
    expect(payload.total).toBe(25);
  });

  it("B1 centavo: fita R$0,25/m 1,49→1,50 m durante a espera (R$0,37→R$0,38) → não grava; 2º clique grava", async () => {
    const fita = {
      id: "fita-a", name: "Fita Cetim", price: 0.25, type: "RIBBON", category: "x", unit: "m",
      inStock: true, disabled: false, ribbonInventory: { status: "ABERTO" },
    };
    useCartStore.setState({ items: [line("f", fita, 1.49)] });
    render(<CartSidebar />);
    expect(shownTotal()).toMatch(/0,37/);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    act(() => useCartStore.setState({ items: [line("f", fita, 1.5)] }));
    await settle(2, "resolve", [fita]);

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("total do pedido mudou"))
    );
    expect(addDocMock).not.toHaveBeenCalled();
    expect(shownTotal()).toMatch(/0,38/);

    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await settle(3, "resolve", [fita]);
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    expect(addDocMock.mock.calls[0][1].items[0].quantity).toBe(1.5);
  });

  it("B1 ponto flutuante: fita R$0,25/m 1,13→1,14 m durante a espera (R$0,28→R$0,29) → não grava; 2º clique grava", async () => {
    const fita = {
      id: "fita-a", name: "Fita Cetim", price: 0.25, type: "RIBBON", category: "x", unit: "m",
      inStock: true, disabled: false, ribbonInventory: { status: "ABERTO" },
    };
    useCartStore.setState({ items: [line("f", fita, 1.13)] });
    render(<CartSidebar />);
    expect(shownTotal()).toMatch(/0,28/);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    act(() => useCartStore.setState({ items: [line("f", fita, 1.14)] }));
    await settle(2, "resolve", [fita]);

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("total do pedido mudou"))
    );
    expect(addDocMock).not.toHaveBeenCalled();
    expect(shownTotal()).toMatch(/0,29/);

    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await settle(3, "resolve", [fita]);
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    expect(addDocMock.mock.calls[0][1].items[0].quantity).toBe(1.14);
  });

  it("B2: linha nova (produto esgotado não lido) + remoção que compensa o total → não grava; 2º clique relê e barra", async () => {
    // A (15) + C (10) = 25 no clique. Na espera: entra D (10, esgotado no
    // catálogo, mas fora da leitura) e sai C — total segue 25.
    const prodD = { id: "prod-d", name: "Laço Vermelho", price: 10, type: "STANDARD_ITEM", category: "x", unit: "un", inStock: true, disabled: false };
    useCartStore.setState({ items: [line("a", prodA), line("c", prodC)] });
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    act(() => {
      useCartStore.getState().addItem(line("d", prodD));
      useCartStore.getState().removeItem("c");
    });
    await settle(2, "resolve", [prodA, prodC]);

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("O carrinho mudou"))
    );
    expect(addDocMock).not.toHaveBeenCalled();
    expect(shownTotal()).toMatch(/25,00/);

    // 2º clique: a leitura agora cobre prod-d e confirma o esgotado.
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => {
      const ids = fetchLiveMock.mock.calls.at(-1)?.[0] ?? [];
      expect(ids).toContain("prod-d");
    });
    await settle(pending.length, "resolve", [prodA, { ...prodD, inStock: false }]);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("esgotado"))
    );
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("M1: clique duplo rápido → uma única leitura de checkout e um único addDoc", async () => {
    useCartStore.setState({ items: [line("a", prodA)] });
    render(<CartSidebar />);
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    fillContact();
    const button = screen.getByText("Finalizar Pedido").closest("button")!;
    // Dois cliques no mesmo tick, antes de qualquer renderização.
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    await settle(2, "resolve", [prodA]);
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    // dá tempo para um eventual segundo fluxo terminar
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(fetchLiveMock).toHaveBeenCalledTimes(2);
    expect(addDocMock).toHaveBeenCalledTimes(1);
  });

  it("M1: guarda é liberada após saída antecipada (nome vazio) — novo clique volta a funcionar", async () => {
    useCartStore.setState({ items: [line("a", prodA)] });
    render(<CartSidebar />);
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await settle(2, "resolve", [prodA]);
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith("Por favor, digite seu nome.")
    );
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await settle(3, "resolve", [prodA]);
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
  });

  it("M2: leitura da abertura de efeito já limpo não sobrescreve esgotado confirmado depois", async () => {
    useCartStore.setState({ items: [line("a", prodA)] });
    const { rerender } = render(<CartSidebar />);
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    // fecha o carrinho (efeito limpo) e uma leitura mais nova confirma esgotado
    act(() => useCartStore.setState({ isCartOpen: false }));
    rerender(<CartSidebar />);
    act(() =>
      useCartStore.getState().recordLiveProducts(["prod-a"], [{ ...prodA, inStock: false } as any])
    );
    // a resposta antiga (em estoque) chega depois
    await settle(1, "resolve", [prodA]);
    expect(useCartStore.getState().knownLive["prod-a"]?.inStock).toBe(false);
  });

  it("M2 carrinho aberto: leitura da abertura (iniciada antes) chega depois do esgotado confirmado pelo checkout → descartada", async () => {
    useCartStore.setState({ items: [line("a", prodA)] });
    render(<CartSidebar />);
    // 1) leitura da abertura pendente, carrinho segue aberto o tempo todo
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    // 2) o checkout (leitura mais nova) confirma o esgotado e barra
    await settle(2, "resolve", [{ ...prodA, inStock: false }]);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("esgotado"))
    );
    expect(useCartStore.getState().isCartOpen).toBe(true);
    // 3) a resposta antiga da abertura (em estoque) chega por último
    await settle(1, "resolve", [prodA]);
    expect(useCartStore.getState().knownLive["prod-a"]?.inStock).toBe(false);
    const finish = screen.getByText("Finalizar Pedido").closest("button")!;
    expect(finish.getAttribute("aria-disabled")).toBe("true");

    // 4) novo clique com releituras falhando: esgotado confirmado segue barrando
    fireEvent.click(finish);
    await settle(3, "reject");
    await settle(4, "reject");
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("M2 carrinho aberto: leitura mais nova da abertura vale sobre resposta mais antiga do checkout", async () => {
    // Ordem inversa: checkout começa, depois a abertura relê (ids mudaram) —
    // a mais nova é a da abertura; a do checkout chegando depois é descartada.
    useCartStore.setState({ items: [line("a", prodA)] });
    render(<CartSidebar />);
    await settle(1, "resolve", [prodA]);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    act(() => {
      useCartStore.getState().addItem(line("c", prodC));
    });
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(3));
    await settle(3, "resolve", [{ ...prodA, inStock: false }, prodC]);
    await settle(2, "resolve", [prodA]);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("esgotado"))
    );
    expect(useCartStore.getState().knownLive["prod-a"]?.inStock).toBe(false);
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("checkout normal sem mudança grava no primeiro clique", async () => {
    useCartStore.setState({ items: [line("a", prodA), line("b", prodB)] });
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(2));
    await settle(2, "resolve", [prodA, prodB]);
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    expect(addDocMock.mock.calls[0][1].total).toBe(75);
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
