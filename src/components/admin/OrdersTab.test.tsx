// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { OrdersTab } from "./OrdersTab";
import * as firestore from "firebase/firestore";
import type { Order } from "@/types/order";

// Mesmo padrão de src/app/meu-pedido/page.test.tsx: objeto estável pro
// useSearchParams (evita loop infinito de efeito por identidade nova a
// cada render) com um URLSearchParams mutável por trás pra cada teste
// controlar os params (`?pedido=`, `?produto=`, `?page=`, ...).
const replaceMock = vi.fn();
const pushMock = vi.fn();
const backMock = vi.fn();
const params = new URLSearchParams();

const searchParamsMock = {
  get: (key: string) => params.get(key),
  toString: () => params.toString(),
  [Symbol.iterator]: () => params[Symbol.iterator](),
  entries: () => params.entries(),
  keys: () => params.keys(),
  values: () => params.values(),
  forEach: (cb: any) => params.forEach(cb),
  has: (key: string) => params.has(key),
  size: 0,
  sort: () => {},
  append: () => {},
  delete: () => {},
  set: () => {},
  getAll: (key: string) => params.getAll(key),
};

vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParamsMock,
  useRouter: () => ({ replace: replaceMock, push: pushMock, back: backMock }),
  usePathname: () => "/admin",
}));

vi.mock("firebase/firestore", async () => {
  const actual = await vi.importActual("firebase/firestore");
  return {
    ...actual,
    collection: vi.fn(),
    query: vi.fn(),
    orderBy: vi.fn(),
    doc: vi.fn(),
    updateDoc: vi.fn(),
    onSnapshot: vi.fn(),
  };
});

window.HTMLElement.prototype.scrollIntoView = vi.fn();

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: "3K2euk9pOQb00AMcoF6X",
    customerName: "Maria Silva",
    customerPhone: "99999-0000",
    total: 50,
    status: "pending",
    paymentMethod: "pix",
    deliveryMethod: "pickup",
    createdAt: new Date().toISOString(),
    items: [
      {
        cartId: "c1",
        type: "SIMPLE",
        quantity: 1,
        product: { name: "Produto Teste" } as any,
      },
    ],
    ...overrides,
  };
}

describe("OrdersTab — deep-link ?pedido= não dispara setState-durante-render", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("pedido");
    params.delete("produto");
    params.delete("page");
    params.delete("status");
  });

  it("expande o pedido do deep-link sem o warning 'Cannot update a component', mesmo quando ele chega só num snapshot posterior", async () => {
    params.set("pedido", "3K2euk9pOQb00AMcoF6X");

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    let emit: (orders: Order[]) => void = () => {};
    (firestore.onSnapshot as any).mockImplementation(
      (_q: any, callback: any) => {
        emit = (orders: Order[]) =>
          callback({
            docChanges: () => [],
            docs: orders.map((o) => ({ id: o.id, data: () => o })),
          });
        // Primeiro snapshot chega vazio: simula o deep-link chegando antes
        // do onSnapshot popular a lista.
        emit([]);
        return () => {};
      }
    );

    render(<OrdersTab />);

    expect(
      errorSpy.mock.calls.some((call) =>
        String(call[0]).includes("Cannot update a component")
      )
    ).toBe(false);

    // A lista carrega de fato numa atualização posterior do onSnapshot.
    emit([makeOrder()]);

    await waitFor(() => {
      expect(screen.getAllByText(/Produto Teste/).length).toBeGreaterThan(0);
    });

    // Item 2 da issue #73: além de expandir, o card/linha do pedido
    // deep-linkado precisa rolar até a tela (não basta o efeito do filtro
    // ativo ter chamado scrollIntoView ao montar).
    const scrollMock = vi.mocked(window.HTMLElement.prototype.scrollIntoView);
    await waitFor(() => {
      expect(scrollMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      });
    });

    const orderScrollIndices = scrollMock.mock.calls.reduce<number[]>(
      (indices, [arg], idx) => {
        if (
          typeof arg === "object" &&
          arg !== null &&
          arg.behavior === "smooth" &&
          arg.block === "start"
        ) {
          indices.push(idx);
        }
        return indices;
      },
      []
    );
    expect(orderScrollIndices).toHaveLength(1);
    const scrolledOrderEl = scrollMock.mock.contexts[orderScrollIndices[0]];
    expect(scrolledOrderEl).toBeInstanceOf(window.HTMLElement);
    if (!(scrolledOrderEl instanceof window.HTMLElement)) {
      throw new Error("Elemento rolado do pedido não é HTMLElement");
    }
    expect(scrolledOrderEl.tagName).not.toBe("BUTTON");
    expect(
      screen
        .getAllByText("Maria Silva")
        .some((node) => scrolledOrderEl.contains(node))
    ).toBe(true);
    expect(
      scrolledOrderEl.contains(
        screen.getByRole("button", { name: /^Todos \(1\)$/ })
      )
    ).toBe(false);

    expect(
      errorSpy.mock.calls.some((call) =>
        String(call[0]).includes("Cannot update a component")
      )
    ).toBe(false);

    errorSpy.mockRestore();
  });

  it("sem ?pedido= na URL, nenhum pedido auto-expande", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    (firestore.onSnapshot as any).mockImplementation(
      (_q: any, callback: any) => {
        callback({
          docChanges: () => [],
          docs: [makeOrder()].map((o) => ({ id: o.id, data: () => o })),
        });
        return () => {};
      }
    );

    render(<OrdersTab />);

    await waitFor(() => {
      expect(screen.getAllByText("Maria Silva").length).toBeGreaterThan(0);
    });

    expect(screen.queryAllByText(/Produto Teste/).length).toBe(0);
    expect(
      errorSpy.mock.calls.some((call) =>
        String(call[0]).includes("Cannot update a component")
      )
    ).toBe(false);

    errorSpy.mockRestore();
  });
});

describe("OrdersTab — área de pedidos mais descritiva (#54)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("pedido");
    params.delete("produto");
    params.delete("page");
    params.delete("status");
  });

  function emitAndExpand(order: Order) {
    params.set("pedido", order.id);
    (firestore.onSnapshot as any).mockImplementation(
      (_q: any, callback: any) => {
        callback({
          docChanges: () => [],
          docs: [order].map((o) => ({ id: o.id, data: () => o })),
        });
        return () => {};
      }
    );
    render(<OrdersTab />);
  }

  it("mostra a observação do cliente quando presente, com indicador visível na linha fechada", async () => {
    emitAndExpand(
      makeOrder({ observation: "Troco para R$ 50, deixar na portaria" })
    );

    await waitFor(() => {
      expect(
        screen.getAllByText(/Troco para R\$ 50, deixar na portaria/).length
      ).toBeGreaterThan(0);
    });
    expect(
      screen.getAllByTitle("Tem observação do cliente").length
    ).toBeGreaterThan(0);
  });

  it("não mostra bloco de observação nem o indicador quando o pedido não tem uma", async () => {
    emitAndExpand(makeOrder());

    await waitFor(() => {
      expect(screen.getAllByText("Maria Silva").length).toBeGreaterThan(0);
    });
    expect(screen.queryAllByText(/Observação do cliente/).length).toBe(0);
    expect(screen.queryAllByTitle("Tem observação do cliente").length).toBe(
      0
    );
  });

  it("descreve o momento do pagamento e, pra PIX, o destino", async () => {
    emitAndExpand(
      makeOrder({
        paymentMethod: "pix",
        paymentTiming: "on_delivery",
        pixPaymentDestination: "carrier",
      })
    );

    await waitFor(() => {
      expect(
        screen.getAllByText(/Pagamento na entrega\/retirada/).length
      ).toBeGreaterThan(0);
      expect(
        screen.getAllByText(/PIX para o motoboy/).length
      ).toBeGreaterThan(0);
    });
  });

  it("pedido pago antecipado via PIX pra loja não confunde com pagamento na entrega", async () => {
    emitAndExpand(
      makeOrder({
        paymentMethod: "pix",
        paymentTiming: "prepaid",
        pixPaymentDestination: "store",
      })
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Pago antecipado/).length).toBeGreaterThan(
        0
      );
      expect(screen.getAllByText(/PIX para a loja/).length).toBeGreaterThan(
        0
      );
    });
  });
});

describe("OrdersTab — item do pedido abre produto do item (issue #73)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("pedido");
    params.delete("produto");
    params.delete("page");
    params.delete("status");
  });

  function mount(order: Order) {
    (firestore.onSnapshot as any).mockImplementation(
      (_q: any, callback: any) => {
        callback({
          docChanges: () => [],
          docs: [order].map((o) => ({ id: o.id, data: () => o })),
        });
        return () => {};
      }
    );
    return render(<OrdersTab />);
  }

  it("mostra o rótulo PIX uma vez na tabela e uma no card (#501)", async () => {
    mount(makeOrder());
    await screen.findAllByText("PIX", { exact: true });
    const table = screen.getByRole("table");
    expect(within(table).getAllByText("PIX", { exact: true })).toHaveLength(1);
    const cardLabels = screen.getAllByText("PIX", { exact: true })
      .filter((label) => !table.contains(label));
    expect(cardLabels).toHaveLength(1);
  });

  it("item com produto: clicar dispara a navegação (push) pro `?produto=<id>` do item, não uma troca de filtro", async () => {
    params.set("pedido", "3K2euk9pOQb00AMcoF6X");
    const order = makeOrder({
      items: [
        {
          cartId: "c1",
          type: "SIMPLE",
          quantity: 2,
          product: {
            id: "prod-perfume-1",
            name: "Perfume Natura Essencial",
            type: "STANDARD_ITEM",
            category: "Perfumaria",
            unit: "un",
            inStock: true,
            disabled: false,
          } as any,
          selectedVariant: {
            id: "var1",
            type: "Cor",
            name: "Vermelho",
            inStock: true,
          },
        },
      ],
    });
    mount(order);

    await waitFor(() => {
      expect(
        screen.getAllByText(/Perfume Natura Essencial/).length
      ).toBeGreaterThan(0);
    });

    const itemButton = screen
      .getAllByText(/Perfume Natura Essencial/)[0]
      .closest("button");
    expect(itemButton).not.toBeNull();
    fireEvent.click(itemButton as HTMLButtonElement);

    expect(pushMock).toHaveBeenCalledTimes(1);
    const [url, opts] = pushMock.mock.calls[0];
    expect(url).toContain("produto=prod-perfume-1");
    expect(opts).toEqual({ scroll: false });
    // Abrir produto é navegação (push), não filtro — não pode reusar
    // router.replace, senão "voltar" não fecharia o modal.
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("com `?pedido=` e `?produto=` já na URL, o modal abre destacando a variante escolhida pelo cliente (não o produto genérico)", async () => {
    params.set("pedido", "3K2euk9pOQb00AMcoF6X");
    params.set("produto", "prod-perfume-1");
    const order = makeOrder({
      items: [
        {
          cartId: "c1",
          type: "SIMPLE",
          quantity: 1,
          product: {
            id: "prod-perfume-1",
            name: "Perfume Natura Essencial",
            type: "STANDARD_ITEM",
            category: "Perfumaria",
            unit: "un",
            inStock: true,
            disabled: false,
          } as any,
          selectedVariant: {
            id: "var1",
            type: "Cor",
            name: "Vermelho",
            inStock: true,
          },
        },
      ],
    });
    mount(order);

    await waitFor(() => {
      expect(
        screen.getByText("Escolhido pelo cliente neste pedido")
      ).toBeInTheDocument();
    });
    expect(screen.getAllByText("Cor: Vermelho").length).toBeGreaterThan(0);
  });

  it("abriu o produto por clique nesta sessão: fechar pelo 'X' usa router.back() (desfaz o push, reencontra o pedido)", async () => {
    params.set("pedido", "3K2euk9pOQb00AMcoF6X");
    const order = makeOrder({
      items: [
        {
          cartId: "c1",
          type: "SIMPLE",
          quantity: 1,
          product: {
            id: "prod-perfume-1",
            name: "Perfume Natura Essencial",
            type: "STANDARD_ITEM",
            category: "Perfumaria",
            unit: "un",
            inStock: true,
            disabled: false,
          } as any,
        },
      ],
    });
    const { rerender } = mount(order);

    await waitFor(() => {
      expect(
        screen.getAllByText(/Perfume Natura Essencial/).length
      ).toBeGreaterThan(0);
    });

    // Clique abre (push) — simula o roteador de verdade aplicando o patch
    // no `params` compartilhado (o mock só registra a chamada) e
    // re-renderiza, igual ao teste de paginação acima.
    const itemButton = screen
      .getAllByText(/Perfume Natura Essencial/)[0]
      .closest("button");
    fireEvent.click(itemButton as HTMLButtonElement);
    expect(pushMock).toHaveBeenCalledTimes(1);
    params.set("produto", "prod-perfume-1");
    rerender(<OrdersTab />);

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    // Fecha pelo "X" do próprio Dialog (Radix, texto sr-only "Close").
    const closeButtons = screen.getAllByRole("button", { name: /close/i });
    fireEvent.click(closeButtons[0]);

    expect(backMock).toHaveBeenCalledTimes(1);
  });

  it("modal aberto direto por link (`?produto=` já na URL, sem clique nesta sessão): fechar NÃO usa router.back() — só remove o param, pra não sair do admin", async () => {
    params.set("pedido", "3K2euk9pOQb00AMcoF6X");
    params.set("produto", "prod-perfume-1");
    const order = makeOrder({
      items: [
        {
          cartId: "c1",
          type: "SIMPLE",
          quantity: 1,
          product: {
            id: "prod-perfume-1",
            name: "Perfume Natura Essencial",
            type: "STANDARD_ITEM",
            category: "Perfumaria",
            unit: "un",
            inStock: true,
            disabled: false,
          } as any,
        },
      ],
    });
    mount(order);

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    const closeButtons = screen.getAllByRole("button", { name: /close/i });
    fireEvent.click(closeButtons[0]);

    expect(backMock).not.toHaveBeenCalled();
    expect(
      replaceMock.mock.calls.some(
        ([url]) => !String(url).includes("produto=")
      )
    ).toBe(true);
  });

  it("item composto sem produto único (CUSTOM_KIT) não quebra: abre um fallback com os componentes, sem tentar abrir o ProductInfoModal", async () => {
    params.set("pedido", "3K2euk9pOQb00AMcoF6X");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const order = makeOrder({
      items: [
        {
          cartId: "c1",
          type: "CUSTOM_KIT",
          quantity: 1,
          kitName: "Kit Aniversário Completo",
          kitComponents: [
            { id: "comp1", name: "Bexiga Rosa" } as any,
            { id: "comp2", name: "Vela Number 5" } as any,
          ],
        },
      ],
    });
    mount(order);

    await waitFor(() => {
      expect(
        screen.getAllByText(/Kit Aniversário Completo/).length
      ).toBeGreaterThan(0);
    });

    const itemButton = screen
      .getAllByText(/Kit Aniversário Completo/)[0]
      .closest("button");
    fireEvent.click(itemButton as HTMLButtonElement);

    await waitFor(() => {
      expect(screen.getByText("Componentes do kit")).toBeInTheDocument();
    });
    expect(screen.getByText("Bexiga Rosa")).toBeInTheDocument();
    expect(screen.getByText("Vela Number 5")).toBeInTheDocument();

    // Nenhum push/replace pra `?produto=` — item composto não tem um
    // produto único pra apontar, então nunca navega pro modal de produto.
    expect(
      pushMock.mock.calls.some(([url]) => String(url).includes("produto="))
    ).toBe(false);
    expect(
      errorSpy.mock.calls.some((call) =>
        String(call[0]).includes("Cannot update a component")
      )
    ).toBe(false);
    errorSpy.mockRestore();
  });
});

describe("OrdersTab — paginação do `?pedido=` numa página > 1 (gotcha da issue #73)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("pedido");
    params.delete("produto");
    params.delete("page");
    params.delete("status");
  });

  function makeManyOrders(count: number): Order[] {
    return Array.from({ length: count }, (_, i) =>
      makeOrder({
        id: `order-${i}`,
        customerName: `Cliente ${i}`,
        createdAt: new Date(2026, 0, count - i).toISOString(),
      })
    );
  }

  it("pedido fora da página 1: calcula a página certa (`page=`) e empurra pra URL em vez de falhar em silêncio", async () => {
    const orders = makeManyOrders(15);
    const target = orders[12]; // índice 12 => página 2 (ITEMS_PER_PAGE=10)
    params.set("pedido", target.id);

    (firestore.onSnapshot as any).mockImplementation(
      (_q: any, callback: any) => {
        callback({
          docChanges: () => [],
          docs: orders.map((o) => ({ id: o.id, data: () => o })),
        });
        return () => {};
      }
    );

    const scrollMock = vi.mocked(window.HTMLElement.prototype.scrollIntoView);

    const { rerender } = render(<OrdersTab />);

    await waitFor(() => {
      expect(
        replaceMock.mock.calls.some(([url]) => String(url).includes("page=2"))
      ).toBe(true);
    });

    // Na página 1 o pedido alvo ainda não montou, então a rolagem do pedido
    // não pode ter disparado ainda (apenas a do filtro ativo).
    expect(scrollMock).not.toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });

    // O mock de router.replace só registra a chamada — simula a navegação
    // de verdade aplicando o patch no `params` compartilhado e re-renderiza,
    // como o Next faria ao processar o replace.
    params.set("page", "2");
    rerender(<OrdersTab />);

    await waitFor(() => {
      expect(screen.getAllByText(target.customerName).length).toBeGreaterThan(
        0
      );
    });
    await waitFor(() => {
      expect(scrollMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      });
    });

    const orderScrollIndices = scrollMock.mock.calls.reduce<number[]>(
      (indices, [arg], idx) => {
        if (
          typeof arg === "object" &&
          arg !== null &&
          arg.behavior === "smooth" &&
          arg.block === "start"
        ) {
          indices.push(idx);
        }
        return indices;
      },
      []
    );
    expect(orderScrollIndices).toHaveLength(1);
    const scrolledOrderEl = scrollMock.mock.contexts[orderScrollIndices[0]];
    expect(scrolledOrderEl).toBeInstanceOf(window.HTMLElement);
    if (!(scrolledOrderEl instanceof window.HTMLElement)) {
      throw new Error("Elemento rolado do pedido não é HTMLElement");
    }
    expect(scrolledOrderEl.tagName).not.toBe("BUTTON");
    expect(
      screen
        .getAllByText(target.customerName)
        .some((node) => scrolledOrderEl.contains(node))
    ).toBe(true);
    expect(scrolledOrderEl.textContent).not.toContain(orders[10].customerName);
  });
});

describe("OrdersTab — ponto de referência e troco pedido (#160)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("pedido");
  });

  function emitAndExpand(order: Order) {
    params.set("pedido", order.id);
    (firestore.onSnapshot as any).mockImplementation(
      (_q: any, callback: any) => {
        callback({
          docChanges: () => [],
          docs: [order].map((o) => ({ id: o.id, data: () => o })),
        });
        return () => {};
      }
    );
    render(<OrdersTab />);
  }

  it("pedido de entrega com ponto de referência preenchido mostra o texto sem precisar abrir o WhatsApp", async () => {
    emitAndExpand(
      makeOrder({
        deliveryMethod: "delivery",
        address: "Rua das Flores, 123, Centro - Boa Vista",
        addressDetails: {
          street: "Rua das Flores",
          number: "123",
          neighborhood: "Centro",
          city: "Boa Vista",
          reference: "Portão azul, ao lado da padaria",
        },
      })
    );

    await waitFor(() => {
      expect(
        screen.getAllByText(/Portão azul, ao lado da padaria/).length
      ).toBeGreaterThan(0);
    });
  });

  it("pedido pago em dinheiro com troco pedido mostra o valor", async () => {
    emitAndExpand(
      makeOrder({
        paymentMethod: "cash",
        changeFor: "50",
      })
    );

    await waitFor(() => {
      expect(
        screen.getAllByText((_, node) =>
          Boolean(node?.textContent?.includes("Troco para R$ 50"))
        ).length
      ).toBeGreaterThan(0);
    });
  });

  it("pedido legado sem addressDetails/changeFor não quebra nem mostra lixo", async () => {
    emitAndExpand(
      makeOrder({
        deliveryMethod: "delivery",
        address: "Rua Antiga, 10 - Centro",
        paymentMethod: "cash",
        // addressDetails e changeFor ausentes, como pedidos gravados
        // antes da #72 — não devem aparecer no objeto.
      })
    );

    await waitFor(() => {
      expect(screen.getAllByText("Maria Silva").length).toBeGreaterThan(0);
    });

    expect(screen.queryAllByText(/Ponto de referência/).length).toBe(0);
    expect(screen.queryAllByText(/Troco para/).length).toBe(0);
    expect(screen.queryAllByText(/undefined/).length).toBe(0);
  });

  it("pedido de retirada não mostra bloco de ponto de referência mesmo se addressDetails vier populado por engano", async () => {
    emitAndExpand(
      makeOrder({
        deliveryMethod: "pickup",
        addressDetails: {
          reference: "Não deveria aparecer",
        },
      })
    );

    await waitFor(() => {
      expect(screen.getAllByText("Maria Silva").length).toBeGreaterThan(0);
    });

    expect(screen.queryAllByText(/Não deveria aparecer/).length).toBe(0);
  });
});

describe("OrdersTab — filtros em linha rolável no mobile preservando md+ (#740)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("pedido");
    params.delete("produto");
    params.delete("page");
    params.delete("status");
  });

  it("mantém os filtros em linha horizontal rolável no celular, sem espremer filhos, e quebra em md+", async () => {
    (firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (_q: unknown, callback: (snap: unknown) => void) => {
        callback({
          docChanges: () => [],
          docs: [makeOrder()].map((o) => ({ id: o.id, data: () => o })),
        });
        return () => {};
      }
    );

    render(<OrdersTab />);

    const allButton = await screen.findByRole("button", { name: /^Todos \(1\)$/ });
    const pendingButton = screen.getByRole("button", { name: /^Pendentes \(1\)$/ });
    const preparingButton = screen.getByRole("button", { name: /^Preparando \(0\)$/ });
    const readyButton = screen.getByRole("button", { name: /^Pronto p\/ Entrega \(0\)$/ });
    const outButton = screen.getByRole("button", { name: /^Saiu p\/ Entrega \(0\)$/ });
    const deliveredButton = screen.getByRole("button", { name: /^Entregues \(0\)$/ });

    const filterButtons = [
      allButton,
      pendingButton,
      preparingButton,
      readyButton,
      outButton,
      deliveredButton,
    ];

    const filterRow = allButton.parentElement;
    expect(filterRow).not.toBeNull();
    expect(filterRow?.classList.contains("flex-nowrap")).toBe(true);
    expect(filterRow?.classList.contains("flex-wrap")).toBe(false);
    expect(filterRow?.classList.contains("overflow-x-auto")).toBe(true);
    expect(filterRow?.classList.contains("-mt-1")).toBe(true);
    expect(filterRow?.classList.contains("pt-1")).toBe(true);
    expect(filterRow?.classList.contains("pb-1")).toBe(true);
    expect(filterRow?.classList.contains("md:mt-0")).toBe(true);
    expect(filterRow?.classList.contains("md:flex-wrap")).toBe(true);
    expect(filterRow?.classList.contains("md:overflow-visible")).toBe(true);
    expect(filterRow?.classList.contains("md:pt-0")).toBe(true);
    expect(filterRow?.classList.contains("md:pb-0")).toBe(true);

    for (const button of filterButtons) {
      expect(button.parentElement).toBe(filterRow);
      expect(button.classList.contains("min-h-11")).toBe(true);
      expect(button.classList.contains("shrink-0")).toBe(true);
      expect(button.classList.contains("whitespace-nowrap")).toBe(true);
    }

    fireEvent.click(pendingButton);
    expect(replaceMock).toHaveBeenCalledWith(
      expect.stringContaining("status=pending"),
      { scroll: false }
    );
  });

  function mockSnapshotWith(orders: Order[]) {
    (
      firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation((_q: unknown, callback: (snap: unknown) => void) => {
      callback({
        docChanges: () => [],
        docs: orders.map((o) => ({ id: o.id, data: () => o })),
      });
      return () => {};
    });
  }

  function mockFilterStripLayout(config: {
    clientWidth: number;
    scrollWidth: number;
    containerOffsetLeft?: number;
    buttons: Record<string, { offsetLeft: number; offsetWidth: number }>;
  }) {
    const isFilterStrip = (el: unknown): el is HTMLElement =>
      el instanceof window.HTMLElement &&
      el.classList.contains("overflow-x-auto");

    const findButtonGeometry = (el: unknown) => {
      if (!(el instanceof window.HTMLButtonElement)) return undefined;
      const text = el.textContent?.trim() ?? "";
      for (const [labelPrefix, geometry] of Object.entries(config.buttons)) {
        if (text.startsWith(labelPrefix)) return geometry;
      }
      return undefined;
    };

    const clientWidthSpy = vi
      .spyOn(window.HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return isFilterStrip(this) ? config.clientWidth : 0;
      });
    const scrollWidthSpy = vi
      .spyOn(window.Element.prototype, "scrollWidth", "get")
      .mockImplementation(function (this: Element) {
        return isFilterStrip(this) ? config.scrollWidth : 0;
      });
    const offsetLeftSpy = vi
      .spyOn(window.HTMLElement.prototype, "offsetLeft", "get")
      .mockImplementation(function (this: HTMLElement) {
        if (isFilterStrip(this)) return config.containerOffsetLeft ?? 0;
        return findButtonGeometry(this)?.offsetLeft ?? 0;
      });
    const offsetWidthSpy = vi
      .spyOn(window.HTMLElement.prototype, "offsetWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return findButtonGeometry(this)?.offsetWidth ?? 0;
      });

    return () => {
      clientWidthSpy.mockRestore();
      scrollWidthSpy.mockRestore();
      offsetLeftSpy.mockRestore();
      offsetWidthSpy.mockRestore();
    };
  }

  it("rola somente a faixa horizontal quando há transbordo e o filtro ativo está fora da área visível, sem chamar scrollIntoView (#748)", async () => {
    params.set("status", "delivered");
    mockSnapshotWith([makeOrder({ status: "delivered" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 680,
      containerOffsetLeft: 16,
      buttons: {
        Todos: { offsetLeft: 20, offsetWidth: 80 },
        Pendentes: { offsetLeft: 108, offsetWidth: 100 },
        Preparando: { offsetLeft: 216, offsetWidth: 110 },
        "Pronto p/ Entrega": { offsetLeft: 334, offsetWidth: 130 },
        "Saiu p/ Entrega": { offsetLeft: 472, offsetWidth: 110 },
        Entregues: { offsetLeft: 590, offsetWidth: 102 },
      },
    });

    try {
      render(<OrdersTab />);

      const deliveredButton = await screen.findByRole("button", {
        name: /^Entregues \(1\)$/,
      });
      const pendingButton = screen.getByRole("button", {
        name: /^Pendentes \(0\)$/,
      });
      const filterRow = deliveredButton.parentElement;
      expect(filterRow).not.toBeNull();

      // Carga inicial com ?status=delivered fora da área visível à direita:
      // botão relativo [574, 676] em faixa [0, 320] => rola até o limite 360.
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 360 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow?.scrollLeft).toBe(360);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      scrollToSpy.mockClear();

      // Troca de filtro para botão fora da área visível à esquerda:
      // Pendentes relativo [92, 192] com scrollLeft=360 => rola para 92 - 8 = 84.
      fireEvent.click(pendingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 84 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow?.scrollLeft).toBe(84);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("não rola a faixa nem chama scrollIntoView quando não há transbordo horizontal (desktop) (#748)", async () => {
    params.set("status", "delivered");
    mockSnapshotWith([makeOrder({ status: "delivered" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 800,
      scrollWidth: 800,
      buttons: {
        Todos: { offsetLeft: 4, offsetWidth: 80 },
        Pendentes: { offsetLeft: 92, offsetWidth: 100 },
        Entregues: { offsetLeft: 500, offsetWidth: 100 },
      },
    });

    try {
      render(<OrdersTab />);

      const deliveredButton = await screen.findByRole("button", {
        name: /^Entregues \(1\)$/,
      });
      const pendingButton = screen.getByRole("button", {
        name: /^Pendentes \(0\)$/,
      });
      const filterRow = deliveredButton.parentElement;

      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow?.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      fireEvent.click(pendingButton);
      expect(pendingButton.classList.contains("bg-slate-800")).toBe(true);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow?.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("não rola a faixa quando o botão ativo já está totalmente visível mesmo com transbordo (#748)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 680,
      buttons: {
        Todos: { offsetLeft: 4, offsetWidth: 80 },
        Pendentes: { offsetLeft: 92, offsetWidth: 100 },
        Entregues: { offsetLeft: 574, offsetWidth: 102 },
      },
    });

    try {
      render(<OrdersTab />);

      const allButton = await screen.findByRole("button", {
        name: /^Todos \(1\)$/,
      });
      const pendingButton = screen.getByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const filterRow = allButton.parentElement;

      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow?.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      fireEvent.click(pendingButton);
      expect(pendingButton.classList.contains("bg-slate-800")).toBe(true);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow?.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("faz fallback para scrollLeft quando container.scrollTo não existe (#748)", async () => {
    params.set("status", "delivered");
    mockSnapshotWith([makeOrder({ status: "delivered" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const originalScrollTo = window.Element.prototype.scrollTo;
    Object.defineProperty(window.Element.prototype, "scrollTo", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 300,
      scrollWidth: 600,
      buttons: {
        Entregues: { offsetLeft: 480, offsetWidth: 100 },
      },
    });

    try {
      render(<OrdersTab />);

      const deliveredButton = await screen.findByRole("button", {
        name: /^Entregues \(1\)$/,
      });
      const filterRow = deliveredButton.parentElement;

      await waitFor(() => {
        expect(filterRow?.scrollLeft).toBe(288);
      });
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      Object.defineProperty(window.Element.prototype, "scrollTo", {
        configurable: true,
        writable: true,
        value: originalScrollTo,
      });
    }
  });

  it("não falha nem rola em ambiente sem layout ou sem scrollIntoView ao montar ou trocar o filtro (#745, #748)", async () => {
    params.set("status", "delivered");
    mockSnapshotWith([makeOrder({ status: "delivered" })]);

    const originalScrollIntoView = window.HTMLElement.prototype.scrollIntoView;
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    Object.defineProperty(window.HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: undefined,
    });

    try {
      render(<OrdersTab />);

      const deliveredButton = await screen.findByRole("button", {
        name: /^Entregues \(1\)$/,
      });
      const pendingButton = screen.getByRole("button", {
        name: /^Pendentes \(0\)$/,
      });
      const filterRow = deliveredButton.parentElement;

      expect(deliveredButton.classList.contains("bg-slate-800")).toBe(true);
      expect(() => fireEvent.click(pendingButton)).not.toThrow();
      expect(pendingButton.classList.contains("bg-slate-800")).toBe(true);
      expect(replaceMock).toHaveBeenCalledWith(
        expect.stringContaining("status=pending"),
        { scroll: false }
      );
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow?.scrollLeft).toBe(0);
    } finally {
      scrollToSpy.mockRestore();
      Object.defineProperty(window.HTMLElement.prototype, "scrollIntoView", {
        configurable: true,
        writable: true,
        value: originalScrollIntoView,
      });
    }
  });
});
