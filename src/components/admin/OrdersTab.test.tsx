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

    // Item 2 da issue #73 / #748: além de expandir, o card/linha do pedido
    // deep-linkado precisa rolar até a tela; esse é o único scrollIntoView
    // esperado, já que o filtro só rola a própria faixa horizontal.
    const scrollMock = vi.mocked(window.HTMLElement.prototype.scrollIntoView);
    await waitFor(() => {
      expect(scrollMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      });
    });
    expect(scrollMock).toHaveBeenCalledTimes(1);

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

  it("mostra Retirada na loja sem botão de motoboy na tabela (#813)", async () => {
    mount(makeOrder());
    const table = within(await screen.findByRole("table"));
    await table.findByRole("cell", { name: "Retirada na loja" });
    expect(table.queryByRole("button", { name: "Copiar p/ Motoboy" })).toBeNull();
  });

  it("mantém o botão de motoboy para entrega na tabela (#813)", async () => {
    mount(makeOrder({ deliveryMethod: "delivery" }));
    const table = within(await screen.findByRole("table"));
    await table.findByRole("button", { name: "Copiar p/ Motoboy" });
  });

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

    // Fecha pelo "X" do próprio Dialog (Radix, texto sr-only "Fechar").
    const closeButtons = screen.getAllByRole("button", { name: /fechar/i });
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

    const closeButtons = screen.getAllByRole("button", { name: /fechar/i });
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

  function makeDOMRect(left: number, width: number): DOMRect {
    return {
      x: left,
      y: 0,
      left,
      top: 0,
      right: left + width,
      bottom: 44,
      width,
      height: 44,
      toJSON: () => ({}),
    };
  }

  function mockFilterStripLayout(config: {
    clientWidth: number;
    scrollWidth: number;
    containerLeft?: number;
    clientLeft?: number;
    hintWidth?: number;
    buttons: Record<string, { left: number; width: number }>;
  }) {
    const containerLeft = config.containerLeft ?? 0;
    const clientLeft = config.clientLeft ?? 0;

    const isFilterStrip = (el: unknown): el is HTMLElement =>
      el instanceof window.HTMLElement &&
      el.classList.contains("overflow-x-auto");

    const isFilterScrollHint = (el: unknown): el is HTMLElement =>
      el instanceof window.HTMLElement &&
      el.getAttribute("data-testid") === "orders-filter-scroll-hint";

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
    const clientLeftSpy = vi
      .spyOn(window.HTMLElement.prototype, "clientLeft", "get")
      .mockImplementation(function (this: HTMLElement) {
        return isFilterStrip(this) ? clientLeft : 0;
      });
    const scrollWidthSpy = vi
      .spyOn(window.Element.prototype, "scrollWidth", "get")
      .mockImplementation(function (this: Element) {
        return isFilterStrip(this) ? config.scrollWidth : 0;
      });
    const rectSpy = vi
      .spyOn(window.Element.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: Element) {
        if (isFilterStrip(this)) {
          return makeDOMRect(
            containerLeft,
            config.clientWidth + clientLeft * 2
          );
        }
        if (isFilterScrollHint(this)) {
          const hintWidth = config.hintWidth != null ? config.hintWidth : 0;
          const left = Number.isFinite(hintWidth)
            ? containerLeft + clientLeft + config.clientWidth - hintWidth
            : 0;
          return makeDOMRect(left, hintWidth);
        }
        const geometry = findButtonGeometry(this);
        if (!geometry) return makeDOMRect(0, 0);
        const strip = this.parentElement;
        const currentScrollLeft =
          strip != null && isFilterStrip(strip) ? strip.scrollLeft : 0;
        const viewportLeft =
          containerLeft + clientLeft + geometry.left - currentScrollLeft;
        return makeDOMRect(viewportLeft, geometry.width);
      });

    return () => {
      clientWidthSpy.mockRestore();
      clientLeftSpy.mockRestore();
      scrollWidthSpy.mockRestore();
      rectSpy.mockRestore();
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
      containerLeft: 16,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 200, width: 110 },
        "Pronto p/ Entrega": { left: 318, width: 130 },
        "Saiu p/ Entrega": { left: 456, width: 110 },
        Entregues: { left: 574, width: 102 },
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

  it("rola a faixa ao trocar para botão parcialmente visível na borda direita com a faixa já rolada, medindo por getBoundingClientRect (#748)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const containerLeft = 16;
    const buttons = {
      Todos: { left: 4, width: 80 },
      Pendentes: { left: 92, width: 100 },
      Preparando: { left: 200, width: 108 },
      "Pronto p/ Entrega": { left: 316, width: 136 },
      "Saiu p/ Entrega": { left: 460, width: 120 },
      Entregues: { left: 588, width: 108 },
    };
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft,
      clientLeft: 2,
      buttons,
    });
    // Simula também motor onde a faixa não é offsetParent e offsetLeft já
    // desconta scrollLeft: uma conta por offsetLeft descontaria scrollLeft
    // duas vezes e julgaria o botão cortado à direita como visível.
    const offsetLeftSpy = vi
      .spyOn(window.HTMLElement.prototype, "offsetLeft", "get")
      .mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains("overflow-x-auto")) return containerLeft;
        const text = this.textContent?.trim() ?? "";
        for (const [labelPrefix, geometry] of Object.entries(buttons)) {
          if (text.startsWith(labelPrefix)) {
            const scrollLeft = this.parentElement?.scrollLeft ?? 0;
            return containerLeft + geometry.left - scrollLeft;
          }
        }
        return 0;
      });
    const offsetWidthSpy = vi
      .spyOn(window.HTMLElement.prototype, "offsetWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        const text = this.textContent?.trim() ?? "";
        for (const [labelPrefix, geometry] of Object.entries(buttons)) {
          if (text.startsWith(labelPrefix)) return geometry.width;
        }
        return 0;
      });

    try {
      render(<OrdersTab />);

      const readyButton = await screen.findByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const pendingButton = screen.getByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const filterRow = readyButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      expect(scrollToSpy).not.toHaveBeenCalled();

      // Faixa já rolada em 110px (área visível [110, 430], degradê [388, 430]):
      // "Pronto p/ Entrega" ocupa [316, 452] — parcialmente visível e cortado
      // em 22px na borda direita => com margem direita do degradê (42 + 8 = 50),
      // rola para 452 - 320 + 50 = 182.
      filterRow.scrollLeft = 110;
      fireEvent.click(readyButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 182 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(182);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      scrollToSpy.mockClear();

      // Com scrollLeft=182 (visível [182, 502]), "Pendentes" [92, 192] fica
      // parcialmente cortado à esquerda => rola para 92 - 8 = 84.
      fireEvent.click(pendingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 84 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(84);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      offsetLeftSpy.mockRestore();
      offsetWidthSpy.mockRestore();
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
    // Botões além de clientWidth mantendo scrollWidth === clientWidth para
    // provar que é a guarda scrollWidth > clientWidth que barra o scroll.
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 800,
      scrollWidth: 800,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 840, width: 100 },
        Entregues: { left: 950, width: 100 },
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
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      // Mesmo com scrollLeft residual e botão além de clientWidth, sem
      // transbordo (scrollWidth === clientWidth) a guarda barra qualquer scroll.
      filterRow.scrollLeft = 24;
      fireEvent.click(pendingButton);
      expect(pendingButton.classList.contains("bg-slate-800")).toBe(true);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(24);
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
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Entregues: { left: 574, width: 102 },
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
        Entregues: { left: 480, width: 100 },
      },
    });

    try {
      render(<OrdersTab />);

      const deliveredButton = await screen.findByRole("button", {
        name: /^Entregues \(1\)$/,
      });
      const filterRow = deliveredButton.parentElement;

      // Entregues [480, 580] em [0, 300] (scrollWidth=600): 580 - 300 + 50 = 330,
      // limitado ao maxScrollLeft (300), onde o indício da direita some.
      await waitFor(() => {
        expect(filterRow?.scrollLeft).toBe(300);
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

  it("não rola a faixa quando o excesso na borda visível é subpixel dentro da tolerância (#750)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 680,
      containerLeft: 16.25,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 99.5, width: 100 },
        Preparando: { left: 168.25, width: 110.25 },
        "Pronto p/ Entrega": { left: 99, width: 130 },
        "Saiu p/ Entrega": { left: 269, width: 110 },
        Entregues: { left: 578.5, width: 102 },
      },
    });

    try {
      render(<OrdersTab />);

      const preparingButton = await screen.findByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const pendingButton = screen.getByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const readyButton = screen.getByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const outButton = screen.getByRole("button", {
        name: /^Saiu p\/ Entrega \(0\)$/,
      });
      const deliveredButton = screen.getByRole("button", {
        name: /^Entregues \(0\)$/,
      });
      const filterRow = preparingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      // Com scrollLeft=0 (área útil livre do degradê de 42px: [0, 278]),
      // "Preparando" termina em 278.5 (+0.5px subpixel): não deve rolar.
      fireEvent.click(preparingButton);
      expect(preparingButton.classList.contains("bg-slate-800")).toBe(true);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      // Com scrollLeft=100 (área útil [100, 378]), "Pendentes" começa em 99.5
      // (-0.5px antes da borda esquerda): dentro da tolerância, não deve rolar.
      filterRow.scrollLeft = 100;
      fireEvent.click(pendingButton);
      expect(pendingButton.classList.contains("bg-slate-800")).toBe(true);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(100);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      // No limite exato da tolerância (+1px na borda direita útil: 379 vs 378 e
      // -1px na borda esquerda: 99 vs 100): também não deve disparar rolagem.
      fireEvent.click(outButton);
      expect(outButton.classList.contains("bg-slate-800")).toBe(true);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(100);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      fireEvent.click(readyButton);
      expect(readyButton.classList.contains("bg-slate-800")).toBe(true);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(100);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      // No fim da faixa (scrollLeft=360, sem indício à direita, visível [360, 680]),
      // "Entregues" termina em 680.5 (+0.5px subpixel): não deve rolar.
      filterRow.scrollLeft = 360;
      fireEvent.click(deliveredButton);
      expect(deliveredButton.classList.contains("bg-slate-800")).toBe(true);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(360);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("rola normalmente com a margem padrão quando o excesso ultrapassa a tolerância subpixel (#750)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 680,
      containerLeft: 16.25,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 98.5, width: 100 },
        "Pronto p/ Entrega": { left: 249.5, width: 130 },
      },
    });

    try {
      render(<OrdersTab />);

      const readyButton = await screen.findByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const pendingButton = screen.getByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const filterRow = readyButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      // Com scrollLeft=100 (área útil livre do degradê de 42px: [100, 378]),
      // "Pronto p/ Entrega" termina em 379.5 (+1.5px além da borda útil >
      // tolerância de 1px) => rola para 379.5 - 320 + 50 = 109.5.
      filterRow.scrollLeft = 100;
      fireEvent.click(readyButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 109.5 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      scrollToSpy.mockClear();

      // Com scrollLeft=100 (visível [100, 420]), "Pendentes" começa em 98.5
      // (-1.5px antes da borda esquerda > tolerância de 1px) => rola para
      // 98.5 - 8 = 90.5.
      filterRow.scrollLeft = 100;
      fireEvent.click(pendingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 90.5 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("exibe indício decorativo de rolagem à direita quando há transbordo e o oculta ao rolar até o fim (#758)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 680,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 200, width: 110 },
        Entregues: { left: 574, width: 102 },
      },
    });

    try {
      render(<OrdersTab />);

      const allButton = await screen.findByRole("button", {
        name: /^Todos \(1\)$/,
      });
      const filterRow = allButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      const hint = await screen.findByTestId("orders-filter-scroll-hint");
      expect(hint).toHaveAttribute("aria-hidden", "true");
      expect(hint.classList.contains("pointer-events-none")).toBe(true);
      expect(hint.classList.contains("md:hidden")).toBe(true);
      expect(hint.classList.contains("from-slate-50")).toBe(true);
      expect(hint.querySelector("svg")).not.toBeNull();
      // Irmão da faixa rolável (não filho) para ficar fixo na borda direita.
      expect(hint.parentElement).toBe(filterRow.parentElement);

      // Ainda há conteúdo escondido à direita (200 + 320 = 520 < 679).
      filterRow.scrollLeft = 200;
      fireEvent.scroll(filterRow);
      expect(
        screen.getByTestId("orders-filter-scroll-hint")
      ).toBeInTheDocument();

      // No limite da tolerância subpixel de 1px (359 + 320 = 679 vs 680): some.
      filterRow.scrollLeft = 359;
      fireEvent.scroll(filterRow);
      expect(
        screen.queryByTestId("orders-filter-scroll-hint")
      ).not.toBeInTheDocument();

      // Rolado exatamente até o fim (360 + 320 = 680): continua oculto.
      filterRow.scrollLeft = 360;
      fireEvent.scroll(filterRow);
      expect(
        screen.queryByTestId("orders-filter-scroll-hint")
      ).not.toBeInTheDocument();

      // Voltando para a esquerda, o indício reaparece.
      filterRow.scrollLeft = 100;
      fireEvent.scroll(filterRow);
      expect(
        screen.getByTestId("orders-filter-scroll-hint")
      ).toBeInTheDocument();
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
    }
  });

  it("não exibe indício de rolagem sem transbordo real (desktop, subpixel ou medidas zero) (#758)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    // 1. Sem layout / medidas zero (padrão do ambiente de teste).
    const firstRender = render(<OrdersTab />);
    await screen.findByRole("button", { name: /^Todos \(1\)$/ });
    expect(
      screen.queryByTestId("orders-filter-scroll-hint")
    ).not.toBeInTheDocument();
    firstRender.unmount();

    // 2. Desktop sem transbordo (scrollWidth === clientWidth).
    const restoreDesktop = mockFilterStripLayout({
      clientWidth: 800,
      scrollWidth: 800,
      buttons: {
        Todos: { left: 4, width: 80 },
      },
    });
    let secondRender: ReturnType<typeof render> | undefined;
    try {
      secondRender = render(<OrdersTab />);
      await screen.findByRole("button", { name: /^Todos \(1\)$/ });
      expect(
        screen.queryByTestId("orders-filter-scroll-hint")
      ).not.toBeInTheDocument();
    } finally {
      secondRender?.unmount();
      restoreDesktop();
    }

    // 3. Diferença subpixel de 1px (321 vs 320): não conta como transbordo real.
    const restoreSubpixel = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 321,
      buttons: {
        Todos: { left: 4, width: 80 },
      },
    });
    try {
      render(<OrdersTab />);
      await screen.findByRole("button", { name: /^Todos \(1\)$/ });
      expect(
        screen.queryByTestId("orders-filter-scroll-hint")
      ).not.toBeInTheDocument();
    } finally {
      restoreSubpixel();
    }
  });

  it("atualiza o indício após auto-scroll do filtro ativo e em resize da janela (#758)", async () => {
    params.set("status", "delivered");
    mockSnapshotWith([makeOrder({ status: "delivered" })]);

    let currentClientWidth = 320;
    const isFilterStrip = (el: unknown): el is HTMLElement =>
      el instanceof window.HTMLElement &&
      el.classList.contains("overflow-x-auto");

    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 680,
      containerLeft: 16,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Entregues: { left: 574, width: 102 },
      },
    });
    const dynamicClientWidthSpy = vi
      .spyOn(window.HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return isFilterStrip(this) ? currentClientWidth : 0;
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

      // Auto-scroll de ?status=delivered rola a faixa até o fim (360):
      // sem conteúdo restante à direita, o indício não deve aparecer.
      await waitFor(() => {
        expect(filterRow?.scrollLeft).toBe(360);
      });
      expect(
        screen.queryByTestId("orders-filter-scroll-hint")
      ).not.toBeInTheDocument();

      // Troca para Pendentes rola de volta para a esquerda (84): indício aparece.
      fireEvent.click(pendingButton);
      await waitFor(() => {
        expect(filterRow?.scrollLeft).toBe(84);
      });
      await waitFor(() => {
        expect(
          screen.getByTestId("orders-filter-scroll-hint")
        ).toBeInTheDocument();
      });

      // Redimensionamento para largura sem transbordo: indício some.
      currentClientWidth = 720;
      fireEvent(window, new Event("resize"));
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });
    } finally {
      dynamicClientWidthSpy.mockRestore();
      restoreLayout();
    }
  });

  it("auto-scroll de filtro intermediário oculto à direita mantém o botão fora dos 42px do degradê com indício visível (#758)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 200, width: 108 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
        "Saiu p/ Entrega": { left: 460, width: 120 },
        Entregues: { left: 588, width: 108 },
      },
    });

    try {
      render(<OrdersTab />);

      const readyButton = await screen.findByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const deliveredButton = screen.getByRole("button", {
        name: /^Entregues \(0\)$/,
      });
      const filterRow = readyButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      // "Pronto p/ Entrega" ocupa [316, 452] e está oculto à direita com scrollLeft=0.
      // Com degradê de 42px + margem de 8px (= 50px): 452 - 320 + 50 = 182.
      // Nova janela [182, 502]; degradê em [460, 502] => botão [316, 452] fica 8px fora do degradê.
      fireEvent.click(readyButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 182 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(182);
      expect(452).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 42);
      expect(
        screen.getByTestId("orders-filter-scroll-hint")
      ).toBeInTheDocument();

      scrollToSpy.mockClear();

      // Último filtro ("Entregues" [588, 696]): clampa no limite 380 e o indício some.
      fireEvent.click(deliveredButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 380 });
      expect(filterRow.scrollLeft).toBe(380);
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("reposiciona botão já visível na faixa mas parcialmente sob o degradê de 42px sem cortar botão largo à esquerda (#758)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 720,
      containerLeft: 16,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 200, width: 108 },
        "Pronto p/ Entrega": { left: 260, width: 290 },
        "Saiu p/ Entrega": { left: 260, width: 340 },
      },
    });

    try {
      render(<OrdersTab />);

      const preparingButton = await screen.findByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const readyButton = screen.getByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const outButton = screen.getByRole("button", {
        name: /^Saiu p\/ Entrega \(0\)$/,
      });
      const filterRow = preparingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      // Com scrollLeft=0 (visível [0, 320]), degradê ocupa [278, 320].
      // "Preparando" [200, 308] está dentro do viewport mas 30px sob o degradê
      // => rola para 308 - 320 + 50 = 38 (visível [38, 358], degradê [316, 358]).
      fireEvent.click(preparingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 38 });
      expect(filterRow.scrollLeft).toBe(38);
      expect(308).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 42);
      expect(
        screen.getByTestId("orders-filter-scroll-hint")
      ).toBeInTheDocument();

      scrollToSpy.mockClear();

      // Botão menor que clientWidth porém largo demais para caber com margem direita
      // completa ([260, 550], width=290): não pode passar de buttonLeft (260) para
      // não cortar o início do rótulo à esquerda.
      fireEvent.click(readyButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 260 });
      expect(filterRow.scrollLeft).toBe(260);

      scrollToSpy.mockClear();

      // Botão >= clientWidth ([260, 600], width=340): mantém alinhamento pela
      // esquerda com margem padrão de 8px (260 - 8 = 252).
      fireEvent.click(outButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 252 });
      expect(filterRow.scrollLeft).toBe(252);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("foco por teclado em botão sob o degradê ou fora da área útil rola somente a faixa com margem de 50px e atualiza o indício (#760)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 200, width: 108 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
        "Saiu p/ Entrega": { left: 460, width: 120 },
        Entregues: { left: 588, width: 108 },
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
      const preparingButton = screen.getByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const readyButton = screen.getByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const deliveredButton = screen.getByRole("button", {
        name: /^Entregues \(0\)$/,
      });
      const filterRow = allButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      expect(scrollToSpy).not.toHaveBeenCalled();

      // Com scrollLeft=0 (visível [0, 320], degradê [278, 320]):
      // foco em "Preparando" [200, 308] (30px sob o degradê) => rola para
      // 308 - 320 + 50 = 38 (botão fica 8px livre do degradê).
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 38 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(38);
      expect(308).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 42);
      expect(
        screen.getByTestId("orders-filter-scroll-hint")
      ).toBeInTheDocument();

      scrollToSpy.mockClear();

      // Simula o Tab nativo do navegador revelando apenas até a borda direita
      // da faixa (scrollLeft=132 => "Pronto p/ Entrega" [316, 452] sob os 42px
      // do degradê [410, 452]) => rola para 452 - 320 + 50 = 182.
      filterRow.scrollLeft = 132;
      fireEvent.focus(readyButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 182 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(182);
      expect(452).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 42);
      expect(
        screen.getByTestId("orders-filter-scroll-hint")
      ).toBeInTheDocument();

      scrollToSpy.mockClear();

      // Foco no último botão ("Entregues" [588, 696]) ainda com sobra à direita
      // (scrollLeft=376) => clampa em maxScrollLeft=380 e oculta o indício.
      filterRow.scrollLeft = 376;
      fireEvent.focus(deliveredButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 380 });
      expect(filterRow.scrollLeft).toBe(380);
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });

      scrollToSpy.mockClear();

      // Shift+Tab voltando para botão fora da borda esquerda ("Pendentes" [92, 192]):
      // rola para 92 - 8 = 84 e reexibe o indício à direita.
      fireEvent.focus(pendingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 84 });
      expect(filterRow.scrollLeft).toBe(84);
      await waitFor(() => {
        expect(
          screen.getByTestId("orders-filter-scroll-hint")
        ).toBeInTheDocument();
      });

      // Foco não troca o filtro ativo nem a URL e nunca chama scrollIntoView.
      expect(allButton.classList.contains("bg-slate-800")).toBe(true);
      expect(replaceMock).not.toHaveBeenCalled();
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("foco por teclado não rola a faixa quando o botão já está visível fora do degradê, sem transbordo ou sem layout (#760)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");

    // 1. Com transbordo, mas botão já totalmente visível fora dos 42px do degradê
    // (ou dentro da tolerância subpixel de 1px na borda útil).
    const restoreOverflow = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 168.25, width: 110.25 },
      },
    });
    let firstRender: ReturnType<typeof render> | undefined;
    try {
      firstRender = render(<OrdersTab />);
      const pendingButton = await screen.findByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const preparingButton = screen.getByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const filterRow = pendingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      fireEvent.focus(pendingButton);
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      firstRender?.unmount();
      restoreOverflow();
    }

    // 2. Desktop sem transbordo (scrollWidth === clientWidth).
    const restoreDesktop = mockFilterStripLayout({
      clientWidth: 800,
      scrollWidth: 800,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 840, width: 100 },
      },
    });
    let secondRender: ReturnType<typeof render> | undefined;
    try {
      secondRender = render(<OrdersTab />);
      const pendingButton = await screen.findByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const filterRow = pendingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      filterRow.scrollLeft = 24;
      fireEvent.focus(pendingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(24);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      secondRender?.unmount();
      restoreDesktop();
    }

    // 3. Sem layout / medidas zero.
    try {
      render(<OrdersTab />);
      const deliveredButton = await screen.findByRole("button", {
        name: /^Entregues \(0\)$/,
      });
      const filterRow = deliveredButton.parentElement;
      expect(() => fireEvent.focus(deliveredButton)).not.toThrow();
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow?.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      scrollToSpy.mockRestore();
    }
  });

  it("foco iniciado por ponteiro em botão sob o degradê não rola antes do clique e preserva rolagem por teclado depois (#760)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 200, width: 108 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
        "Saiu p/ Entrega": { left: 460, width: 120 },
        Entregues: { left: 588, width: 108 },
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
      const preparingButton = screen.getByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const filterRow = allButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      // 1. Clique iniciado por ponteiro em "Preparando" [200, 308] (sob o degradê
      // [278, 320]): o focus durante mousedown NÃO pode deslocar a faixa antes
      // do mouseup/click, mantendo o botão sob o ponteiro.
      fireEvent.pointerDown(preparingButton);
      fireEvent.mouseDown(preparingButton);
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);
      expect(allButton.classList.contains("bg-slate-800")).toBe(true);

      // Ao completar o clique, o filtro é selecionado e só então o auto-scroll
      // do filtro ativo (#748/#758) reposiciona a faixa em 38px.
      fireEvent.pointerUp(preparingButton);
      fireEvent.mouseUp(preparingButton);
      fireEvent.click(preparingButton);
      expect(preparingButton.classList.contains("bg-slate-800")).toBe(true);
      expect(
        replaceMock.mock.calls.some(([url]) =>
          String(url).includes("status=preparing")
        )
      ).toBe(true);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 38 });
      expect(filterRow.scrollLeft).toBe(38);

      // 2. Volta manualmente para scrollLeft=0 e testa foco via pointerDown ou
      // mouseDown isolados: nenhum dos dois pode deslocar a faixa.
      filterRow.scrollLeft = 0;
      scrollToSpy.mockClear();

      fireEvent.pointerDown(preparingButton);
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);

      fireEvent.mouseDown(preparingButton);
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);

      // 3. Foco sem ponteiro (teclado) na mesma geometria continua rolando 38px.
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 38 });
      expect(filterRow.scrollLeft).toBe(38);

      // 4. Gestos de ponteiro encerrados sem disparar focus (ex.: botão já focado,
      // Safari ou arrasto horizontal cancelado) limpam o marcador para que um Tab
      // posterior no mesmo botão volte a rolar 38px.
      filterRow.scrollLeft = 0;
      scrollToSpy.mockClear();
      fireEvent.pointerDown(preparingButton);
      fireEvent.mouseDown(preparingButton);
      fireEvent.pointerUp(preparingButton);
      fireEvent.mouseUp(preparingButton);
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 38 });
      expect(filterRow.scrollLeft).toBe(38);

      filterRow.scrollLeft = 0;
      scrollToSpy.mockClear();
      fireEvent.pointerDown(preparingButton);
      fireEvent.pointerCancel(preparingButton);
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 38 });
      expect(filterRow.scrollLeft).toBe(38);

      filterRow.scrollLeft = 0;
      scrollToSpy.mockClear();
      fireEvent.pointerDown(preparingButton);
      fireEvent.keyDown(window, { key: "Tab" });
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 38 });
      expect(filterRow.scrollLeft).toBe(38);

      // 5. pointerDown em outro botão não suprime o foco em "Preparando".
      filterRow.scrollLeft = 0;
      scrollToSpy.mockClear();
      fireEvent.pointerDown(pendingButton);
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 38 });
      expect(filterRow.scrollLeft).toBe(38);

      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("usa a largura real medida do indício (ex.: 63px com fonte raiz maior) como inset e margem direita no auto-scroll do filtro ativo e no foco por teclado (#762)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 63,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 170, width: 100 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
        "Saiu p/ Entrega": { left: 460, width: 120 },
        Entregues: { left: 588, width: 108 },
      },
    });

    try {
      render(<OrdersTab />);

      const preparingButton = await screen.findByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const readyButton = screen.getByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const filterRow = preparingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();

      // Auto-scroll do filtro ativo: com degradê medido em 63px (área útil
      // [0, 257]), "Preparando" [170, 270] fica 13px sob o degradê (com 42px
      // fixos pareceria visível em [0, 278] e não rolaria). Alvo: 270 - 320 +
      // (63 + 8) = 21.
      fireEvent.click(preparingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 21 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(21);
      expect(270).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 63);

      scrollToSpy.mockClear();

      // Auto-scroll para botão oculto à direita: "Pronto p/ Entrega" [316, 452]
      // => 452 - 320 + (63 + 8) = 203 (não 182 da constante 42 + 8).
      fireEvent.click(readyButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 203 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(203);
      expect(452).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 63);

      // Foco por teclado (#760) no botão sob o degradê medido de 63px:
      // "Preparando" [170, 270] com scrollLeft=0 => 270 - 320 + 71 = 21.
      filterRow.scrollLeft = 0;
      scrollToSpy.mockClear();
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 21 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(21);
      expect(270).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 63);

      // Foco por teclado em "Pronto p/ Entrega" [316, 452] após Tab nativo até
      // a borda direita (scrollLeft=132) => 452 - 320 + 71 = 203 (não 182).
      filterRow.scrollLeft = 132;
      scrollToSpy.mockClear();
      fireEvent.focus(readyButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 203 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(203);
      expect(452).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 63);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("usa o fallback de 42px quando o indício ainda não montou ou retorna medida inválida (<= 0 ou NaN) (#762)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");

    // 1. Primeira pintura com ?status=ready antes de o indício montar:
    // usa fallback 42 + 8 = 50 (452 - 320 + 50 = 182). Depois que o indício
    // monta com 63px, foco por teclado em "Saiu p/ Entrega" [460, 580] passa
    // a usar 63 + 8 = 71 (580 - 320 + 71 = 331, não 310).
    params.set("status", "ready");
    const restoreFirstPaint = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 63,
      buttons: {
        Todos: { left: 4, width: 80 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
        "Saiu p/ Entrega": { left: 460, width: 120 },
      },
    });
    let firstRender: ReturnType<typeof render> | undefined;
    try {
      firstRender = render(<OrdersTab />);
      const outButton = await screen.findByRole("button", {
        name: /^Saiu p\/ Entrega \(0\)$/,
      });
      const filterRow = outButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledWith({ left: 182 });
      });
      await screen.findByTestId("orders-filter-scroll-hint");

      filterRow.scrollLeft = 260;
      scrollToSpy.mockClear();
      fireEvent.focus(outButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 331 });
      expect(filterRow.scrollLeft).toBe(331);
    } finally {
      firstRender?.unmount();
      restoreFirstPaint();
      params.delete("status");
      scrollToSpy.mockClear();
    }

    // 2. Medidas inválidas (negativa e NaN) no elemento montado caem no fallback 42.
    for (const invalidHintWidth of [-10, Number.NaN]) {
      const restoreInvalid = mockFilterStripLayout({
        clientWidth: 320,
        scrollWidth: 700,
        containerLeft: 16,
        hintWidth: invalidHintWidth,
        buttons: {
          Todos: { left: 4, width: 80 },
          "Pronto p/ Entrega": { left: 316, width: 136 },
        },
      });
      let currentRender: ReturnType<typeof render> | undefined;
      try {
        currentRender = render(<OrdersTab />);
        const readyButton = await screen.findByRole("button", {
          name: /^Pronto p\/ Entrega \(0\)$/,
        });
        const filterRow = readyButton.parentElement;
        expect(filterRow).not.toBeNull();
        if (!filterRow) throw new Error("Faixa de filtros não encontrada");

        await screen.findByTestId("orders-filter-scroll-hint");

        fireEvent.click(readyButton);
        await waitFor(() => {
          expect(scrollToSpy).toHaveBeenCalledTimes(1);
        });
        expect(scrollToSpy).toHaveBeenCalledWith({ left: 182 });
        expect(filterRow.scrollLeft).toBe(182);

        filterRow.scrollLeft = 132;
        scrollToSpy.mockClear();
        fireEvent.focus(readyButton);
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
        expect(scrollToSpy).toHaveBeenCalledWith({ left: 182 });
        expect(filterRow.scrollLeft).toBe(182);
      } finally {
        currentRender?.unmount();
        restoreInvalid();
        scrollToSpy.mockClear();
      }
    }

    scrollToSpy.mockRestore();
  });

  it("corrige uma vez a posição do filtro ativo após o indício montar na primeira pintura com ?status= quando a largura real (60px) excede o fallback de 42px (#764)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");

    // 1. ?status=ready ([316, 452]) com degradê real de 60px:
    // antes de o indício montar usa fallback 42 + 8 = 50 => 452 - 320 + 50 = 182
    // (ainda fica 10px sob o degradê real [442, 502]). Assim que o indício monta
    // com 60px, corrige uma única vez para 452 - 320 + (60 + 8) = 200.
    params.set("status", "ready");
    const restoreOffscreen = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 170, width: 100 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
        "Saiu p/ Entrega": { left: 460, width: 120 },
        Entregues: { left: 588, width: 108 },
      },
    });
    let firstRender: ReturnType<typeof render> | undefined;
    try {
      firstRender = render(<OrdersTab />);
      const readyButton = await screen.findByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const filterRow = readyButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");
      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(200);
      });

      expect(scrollToSpy).toHaveBeenCalledTimes(2);
      expect(scrollToSpy).toHaveBeenNthCalledWith(1, { left: 182 });
      expect(scrollToSpy).toHaveBeenNthCalledWith(2, { left: 200 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(scrollToSpy.mock.contexts[1]).toBe(filterRow);
      expect(452).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 60);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      firstRender?.unmount();
      restoreOffscreen();
      params.delete("status");
      scrollToSpy.mockClear();
    }

    // 2. ?status=preparing ([170, 270]) com degradê real de 60px:
    // com fallback de 42px ([0, 278]) parece visível e não rola na primeira
    // passagem; ao montar o indício de 60px ([0, 260]), corrige uma única vez
    // para 270 - 320 + (60 + 8) = 18.
    params.set("status", "preparing");
    const restoreUnderRealHint = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Preparando: { left: 170, width: 100 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
      },
    });
    let secondRender: ReturnType<typeof render> | undefined;
    try {
      secondRender = render(<OrdersTab />);
      const preparingButton = await screen.findByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const filterRow = preparingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");
      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(18);
      });

      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 18 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(270).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 60);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      secondRender?.unmount();
      restoreUnderRealHint();
      params.delete("status");
      scrollToSpy.mockRestore();
    }
  });

  it("não dispara scroll extra após o indício montar quando o filtro ativo já fica fora do degradê real, sem ?status= ou sem transbordo (#764)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");

    // 1. ?status=ready com largura real menor (30px): após o scroll inicial
    // pelo fallback (182), o botão [316, 452] já fica bem fora do degradê real
    // [472, 502] — nenhuma segunda rolagem deve ocorrer.
    params.set("status", "ready");
    const restoreSmallerHint = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 30,
      buttons: {
        Todos: { left: 4, width: 80 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
      },
    });
    let firstRender: ReturnType<typeof render> | undefined;
    try {
      firstRender = render(<OrdersTab />);
      const readyButton = await screen.findByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const filterRow = readyButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 182 });
      expect(filterRow.scrollLeft).toBe(182);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      firstRender?.unmount();
      restoreSmallerHint();
      params.delete("status");
      scrollToSpy.mockClear();
    }

    // 2. ?status=pending ([92, 192]) já visível fora do degradê real de 60px
    // ([0, 260]): nenhum scroll inicial nem pós-montagem.
    params.set("status", "pending");
    const restoreVisibleWithStatus = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
      },
    });
    let secondRender: ReturnType<typeof render> | undefined;
    try {
      secondRender = render(<OrdersTab />);
      const pendingButton = await screen.findByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const filterRow = pendingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      secondRender?.unmount();
      restoreVisibleWithStatus();
      params.delete("status");
      scrollToSpy.mockClear();
    }

    // 3. Sem ?status= na URL ("all", [4, 84]) com degradê real de 60px:
    // nenhum scroll ao montar o indício.
    const restoreNoStatus = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
      },
    });
    let thirdRender: ReturnType<typeof render> | undefined;
    try {
      thirdRender = render(<OrdersTab />);
      const allButton = await screen.findByRole("button", {
        name: /^Todos \(1\)$/,
      });
      const filterRow = allButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      thirdRender?.unmount();
      restoreNoStatus();
      scrollToSpy.mockClear();
    }

    // 4. Desktop sem transbordo (scrollWidth === clientWidth) com ?status=ready:
    // indício não monta e nenhuma rolagem ocorre.
    params.set("status", "ready");
    const restoreDesktop = mockFilterStripLayout({
      clientWidth: 800,
      scrollWidth: 800,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        "Pronto p/ Entrega": { left: 840, width: 136 },
      },
    });
    let fourthRender: ReturnType<typeof render> | undefined;
    try {
      fourthRender = render(<OrdersTab />);
      const readyButton = await screen.findByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const filterRow = readyButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      expect(
        screen.queryByTestId("orders-filter-scroll-hint")
      ).not.toBeInTheDocument();
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      fourthRender?.unmount();
      restoreDesktop();
      params.delete("status");
      scrollToSpy.mockRestore();
    }
  });

  it("não repete a correção pós-montagem nem desfaz rolagem manual ao remontar o indício por scroll ou resize (#764)", async () => {
    mockSnapshotWith([makeOrder({ status: "delivered" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");

    // 1. Após a correção única de ?status=ready (182 -> 200), rolar manualmente
    // até o fim (desmonta o indício) e voltar ao início (remonta o indício),
    // ou redimensionar para desktop e voltar para mobile, nunca puxa de volta.
    params.set("status", "ready");
    let currentClientWidth = 320;
    const isFilterStrip = (el: unknown): el is HTMLElement =>
      el instanceof window.HTMLElement &&
      el.classList.contains("overflow-x-auto");

    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        "Pronto p/ Entrega": { left: 316, width: 136 },
        Entregues: { left: 588, width: 108 },
      },
    });
    const dynamicClientWidthSpy = vi
      .spyOn(window.HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return isFilterStrip(this) ? currentClientWidth : 0;
      });
    let firstRender: ReturnType<typeof render> | undefined;
    try {
      firstRender = render(<OrdersTab />);
      const readyButton = await screen.findByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const filterRow = readyButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");
      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(200);
      });
      expect(scrollToSpy).toHaveBeenCalledTimes(2);

      scrollToSpy.mockClear();

      // Rolagem manual até o fim: indício desmonta.
      filterRow.scrollLeft = 380;
      fireEvent.scroll(filterRow);
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });

      // Rolagem manual de volta ao início: indício remonta, mas não pode
      // re-rolar o filtro ativo nem desfazer scrollLeft=0.
      filterRow.scrollLeft = 0;
      fireEvent.scroll(filterRow);
      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);

      // Resize para desktop (desmonta o indício) e volta para mobile (remonta):
      // também não pode re-rolar nem desfazer a posição manual.
      currentClientWidth = 720;
      fireEvent(window, new Event("resize"));
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });

      currentClientWidth = 320;
      fireEvent(window, new Event("resize"));
      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      firstRender?.unmount();
      dynamicClientWidthSpy.mockRestore();
      restoreLayout();
      params.delete("status");
      scrollToSpy.mockClear();
    }

    // 2. ?status=delivered clampa no fim da faixa (380), onde o indício não
    // monta na primeira pintura: quando o usuário rolar manualmente para a
    // esquerda e o indício montar pela primeira vez, não pode puxar de volta.
    params.set("status", "delivered");
    const restoreEndClamp = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        Entregues: { left: 588, width: 108 },
      },
    });
    let secondRender: ReturnType<typeof render> | undefined;
    try {
      secondRender = render(<OrdersTab />);
      const deliveredButton = await screen.findByRole("button", {
        name: /^Entregues \(1\)$/,
      });
      const filterRow = deliveredButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(380);
      });
      expect(
        screen.queryByTestId("orders-filter-scroll-hint")
      ).not.toBeInTheDocument();

      scrollToSpy.mockClear();

      filterRow.scrollLeft = 100;
      fireEvent.scroll(filterRow);
      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(100);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      secondRender?.unmount();
      restoreEndClamp();
      params.delete("status");
      scrollToSpy.mockRestore();
    }
  });

  it("reduz a margem esquerda o mínimo necessário para botão largo vindo da esquerda caber fora do degradê e mantém 8px se não couber na útil (#766)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    // Faixa 320px, indício 42px => largura útil de 278px.
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 42,
      buttons: {
        Todos: { left: 4, width: 80 },
        // 276px <= 278px (cabe na útil), mas 276 + 8 = 284 > 278 => margem esquerda 2px.
        Pendentes: { left: 92, width: 276 },
        // 278px === 278px (limite exato da útil) => margem esquerda 0px (nunca negativa).
        Preparando: { left: 92, width: 278 },
        // 290px > 278px (não cabe na útil, mas < 320px) => preserva margem esquerda 8px.
        "Pronto p/ Entrega": { left: 92, width: 290 },
        // 340px >= 320px => preserva margem esquerda 8px.
        "Saiu p/ Entrega": { left: 92, width: 340 },
        Entregues: { left: 588, width: 108 },
      },
    });

    try {
      render(<OrdersTab />);

      const pendingButton = await screen.findByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const preparingButton = screen.getByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const readyButton = screen.getByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const outButton = screen.getByRole("button", {
        name: /^Saiu p\/ Entrega \(0\)$/,
      });
      const deliveredButton = screen.getByRole("button", {
        name: /^Entregues \(0\)$/,
      });
      const filterRow = pendingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();

      // 1. Clique em botão largo (276px) fora de vista à esquerda (scrollLeft=200):
      // margem reduzida para 278 - 276 = 2px => rola para 92 - 2 = 90 (não 84),
      // deixando a borda direita (368) fora do degradê [368, 410].
      filterRow.scrollLeft = 200;
      fireEvent.click(pendingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 90 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(90);
      expect(368).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 42);

      // Re-focar já posicionado em 90px não cria rolagem espúria.
      scrollToSpy.mockClear();
      fireEvent.focus(pendingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(90);

      // 2. Foco por teclado (#760) vindo da esquerda com scroll intermediário (200)
      // também usa margem reduzida de 2px (90).
      filterRow.scrollLeft = 200;
      scrollToSpy.mockClear();
      fireEvent.focus(pendingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 90 });
      expect(filterRow.scrollLeft).toBe(90);

      // 3. Voltando do fim da faixa (Entregues, scrollLeft=380, indício oculto)
      // por Shift+Tab para botão largo à esquerda: no destino (90) o indício volta
      // a aparecer, então já rola direto para 90 (não 84) com direita fora do degradê.
      scrollToSpy.mockClear();
      fireEvent.click(deliveredButton);
      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(380);
      });
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });

      scrollToSpy.mockClear();
      fireEvent.focus(pendingButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 90 });
      expect(filterRow.scrollLeft).toBe(90);
      expect(368).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 42);
      await screen.findByTestId("orders-filter-scroll-hint");

      // 4. Botão com largura exatamente igual à útil (278px): margem esquerda 0px
      // (nunca negativa) => rola para 92.
      filterRow.scrollLeft = 200;
      scrollToSpy.mockClear();
      fireEvent.click(preparingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 92 });
      expect(filterRow.scrollLeft).toBe(92);
      expect(370).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 42);

      // 5. Botão mais largo que a útil (290px > 278px) vindo da esquerda: mantém
      // alinhamento pela esquerda com margem padrão de 8px (92 - 8 = 84).
      filterRow.scrollLeft = 200;
      scrollToSpy.mockClear();
      fireEvent.click(readyButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 84 });
      expect(filterRow.scrollLeft).toBe(84);

      // 6. Botão >= clientWidth (340px >= 320px) vindo da esquerda: mantém 8px (84).
      filterRow.scrollLeft = 200;
      scrollToSpy.mockClear();
      fireEvent.click(outButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 84 });
      expect(filterRow.scrollLeft).toBe(84);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("usa a largura real medida do indício ao reduzir a margem esquerda para botão largo vindo da esquerda (#766, #762)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    // Faixa 320px, indício real medido em 60px => largura útil de 260px.
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        // 258px <= 260px, mas 258 + 8 = 266 > 260 => margem reduzida para 2px (90).
        Pendentes: { left: 92, width: 258 },
        // 276px caberia em 278px (fallback 42), mas > 260px real => mantém 8px (84).
        Preparando: { left: 92, width: 276 },
        // Botão normal (100px + 8 <= 260) => mantém 8px (84).
        "Pronto p/ Entrega": { left: 92, width: 100 },
      },
    });

    try {
      render(<OrdersTab />);

      const pendingButton = await screen.findByRole("button", {
        name: /^Pendentes \(1\)$/,
      });
      const preparingButton = screen.getByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const readyButton = screen.getByRole("button", {
        name: /^Pronto p\/ Entrega \(0\)$/,
      });
      const filterRow = pendingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");

      // Botão 258px [92, 350] vindo da esquerda: 260 - 258 = 2px => rola para 90
      // (com 42px fixos rolaria para 84 e deixaria 6px sob o degradê real de 60px).
      filterRow.scrollLeft = 200;
      fireEvent.click(pendingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 90 });
      expect(filterRow.scrollLeft).toBe(90);
      expect(350).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 60);

      // Botão 276px [92, 368] não cabe na útil real (260px): mantém 8px => 84.
      filterRow.scrollLeft = 200;
      scrollToSpy.mockClear();
      fireEvent.click(preparingButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 84 });
      expect(filterRow.scrollLeft).toBe(84);

      // Botão normal 100px [92, 192] cabe com folga na útil real: mantém 8px => 84.
      filterRow.scrollLeft = 200;
      scrollToSpy.mockClear();
      fireEvent.click(readyButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 84 });
      expect(filterRow.scrollLeft).toBe(84);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("preserva a margem esquerda com largura real de 60px após remontagem do indício ao voltar do fim da faixa por clique e por foco (#766, #764, #760)", async () => {
    mockSnapshotWith([makeOrder({ status: "delivered" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    // Faixa 320px, scrollWidth 700 (fim da faixa em 380, indício desmontado),
    // largura real do indício = 60px (útil real 260px != fallback 278px).
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 60,
      buttons: {
        Todos: { left: 4, width: 80 },
        // 258px <= 260px real => margem esquerda 2px (alvo 348).
        Pendentes: { left: 350, width: 258 },
        // 276px <= 278px fallback, mas > 260px real => preserva margem 8px (alvo 342).
        Preparando: { left: 350, width: 276 },
        Entregues: { left: 588, width: 108 },
      },
    });

    try {
      render(<OrdersTab />);

      const pendingButton = await screen.findByRole("button", {
        name: /^Pendentes \(0\)$/,
      });
      const preparingButton = screen.getByRole("button", {
        name: /^Preparando \(0\)$/,
      });
      const deliveredButton = screen.getByRole("button", {
        name: /^Entregues \(1\)$/,
      });
      const filterRow = pendingButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      const goToStripEnd = async () => {
        if (!deliveredButton.classList.contains("bg-slate-800")) {
          fireEvent.click(deliveredButton);
        }
        if (filterRow.scrollLeft !== 380) {
          filterRow.scrollLeft = 380;
          fireEvent.scroll(filterRow);
        }
        await waitFor(() => {
          expect(filterRow.scrollLeft).toBe(380);
        });
        await waitFor(() => {
          expect(
            screen.queryByTestId("orders-filter-scroll-hint")
          ).not.toBeInTheDocument();
        });
        scrollToSpy.mockClear();
        replaceMock.mockClear();
      };

      // 1. Clique em botão 258px [350, 608] partindo do fim da faixa (indício desmontado):
      // fallback 42px rola para 342; ao remontar com 60px, corrige pelo ramo esquerdo
      // para 348 (margem 2px, direita 608 fora do degradê [608, 668]).
      await goToStripEnd();
      fireEvent.click(pendingButton);
      await screen.findByTestId("orders-filter-scroll-hint");
      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(348);
      });
      expect(scrollToSpy).toHaveBeenCalledTimes(2);
      expect(scrollToSpy).toHaveBeenNthCalledWith(1, { left: 342 });
      expect(scrollToSpy).toHaveBeenNthCalledWith(2, { left: 348 });
      expect(608).toBeLessThanOrEqual(filterRow.scrollLeft + 320 - 60);

      // Refocar 258px na posição final (348) não cria rolagem espúria.
      scrollToSpy.mockClear();
      fireEvent.focus(pendingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(348);

      // 2. Clique em botão 276px [350, 626] partindo do fim da faixa (indício desmontado):
      // fallback 42px reduz indevidamente para 348; ao remontar com 60px, corrige pelo
      // ramo esquerdo voltando para 342 (margem padrão de 8px).
      await goToStripEnd();
      fireEvent.click(preparingButton);
      await screen.findByTestId("orders-filter-scroll-hint");
      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(342);
      });
      expect(scrollToSpy).toHaveBeenCalledTimes(2);
      expect(scrollToSpy).toHaveBeenNthCalledWith(1, { left: 348 });
      expect(scrollToSpy).toHaveBeenNthCalledWith(2, { left: 342 });

      // Refocar 276px na posição final (342) não cria rolagem espúria.
      scrollToSpy.mockClear();
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(342);

      // 3. Foco por teclado (#760) em 258px partindo do fim da faixa (filtro ativo
      // permanece "Entregues"): arma correção única para o botão focado e termina em 348.
      await goToStripEnd();
      fireEvent.focus(pendingButton);
      await screen.findByTestId("orders-filter-scroll-hint");
      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(348);
      });
      expect(scrollToSpy).toHaveBeenCalledTimes(2);
      expect(scrollToSpy).toHaveBeenNthCalledWith(1, { left: 342 });
      expect(scrollToSpy).toHaveBeenNthCalledWith(2, { left: 348 });
      expect(deliveredButton.classList.contains("bg-slate-800")).toBe(true);
      expect(replaceMock).not.toHaveBeenCalled();

      // Refocar 258px em 348 não cria rolagem espúria.
      scrollToSpy.mockClear();
      fireEvent.focus(pendingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(348);

      // Remontagem posterior por rolagem manual não repete a correção nem desfaz posição.
      filterRow.scrollLeft = 380;
      fireEvent.scroll(filterRow);
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });
      filterRow.scrollLeft = 0;
      fireEvent.scroll(filterRow);
      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(0);

      // 4. Foco por teclado (#760) em 276px partindo do fim da faixa (filtro ativo
      // permanece "Entregues"): fallback rola para 348 e correção volta para 342.
      await goToStripEnd();
      fireEvent.focus(preparingButton);
      await screen.findByTestId("orders-filter-scroll-hint");
      await waitFor(() => {
        expect(filterRow.scrollLeft).toBe(342);
      });
      expect(scrollToSpy).toHaveBeenCalledTimes(2);
      expect(scrollToSpy).toHaveBeenNthCalledWith(1, { left: 348 });
      expect(scrollToSpy).toHaveBeenNthCalledWith(2, { left: 342 });
      expect(deliveredButton.classList.contains("bg-slate-800")).toBe(true);
      expect(replaceMock).not.toHaveBeenCalled();

      // Refocar 276px em 342 não cria rolagem espúria.
      scrollToSpy.mockClear();
      fireEvent.focus(preparingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(342);

      // 5. Foco iniciado por ponteiro (suprimido) partindo do fim da faixa não rola
      // nem arma correção para remontagem manual posterior do indício.
      await goToStripEnd();
      fireEvent.pointerDown(pendingButton);
      fireEvent.focus(pendingButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(380);
      filterRow.scrollLeft = 342;
      fireEvent.scroll(filterRow);
      await screen.findByTestId("orders-filter-scroll-hint");
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(342);
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });

  it("não bloqueia a rolagem do ramo direito para botão mais largo que a útil quando o destino alcança o fim da faixa e desmonta o indício (#766)", async () => {
    mockSnapshotWith([makeOrder({ status: "pending" })]);

    const scrollIntoViewMock = vi.mocked(
      window.HTMLElement.prototype.scrollIntoView
    );
    const scrollToSpy = vi.spyOn(window.Element.prototype, "scrollTo");
    // Geometria do B1 (#766): faixa 320px, conteúdo 700px (maxScrollLeft = 380),
    // indício 42px (útil = 278px) e botão "Entregues" em [380, 696] (largura 316px > 278px).
    const restoreLayout = mockFilterStripLayout({
      clientWidth: 320,
      scrollWidth: 700,
      containerLeft: 16,
      hintWidth: 42,
      buttons: {
        Todos: { left: 4, width: 80 },
        Pendentes: { left: 92, width: 100 },
        Entregues: { left: 380, width: 316 },
      },
    });

    try {
      render(<OrdersTab />);

      const allButton = await screen.findByRole("button", {
        name: /^Todos \(1\)$/,
      });
      const deliveredButton = screen.getByRole("button", {
        name: /^Entregues \(0\)$/,
      });
      const filterRow = deliveredButton.parentElement;
      expect(filterRow).not.toBeNull();
      if (!filterRow) throw new Error("Faixa de filtros não encontrada");

      await screen.findByTestId("orders-filter-scroll-hint");

      // 1. Clique em botão [380, 696] partindo de scrollLeft = 372 (visível [372, 692],
      // botão cortado à direita e na margem esquerda de 8px): avançar até 380 (= maxScrollLeft)
      // elimina o transbordo à direita, desmonta o indício e revela o botão inteiro.
      filterRow.scrollLeft = 372;
      fireEvent.scroll(filterRow);
      await screen.findByTestId("orders-filter-scroll-hint");
      scrollToSpy.mockClear();

      fireEvent.click(deliveredButton);
      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledTimes(1);
      });
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 380 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(380);
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });

      // Refocar já no fim da faixa (380, sem indício) não dispara rolagem extra.
      scrollToSpy.mockClear();
      fireEvent.focus(deliveredButton);
      expect(scrollToSpy).not.toHaveBeenCalled();
      expect(filterRow.scrollLeft).toBe(380);

      // 2. Foco por teclado (#760) no mesmo botão [380, 696] partindo de scrollLeft = 372
      // com filtro ativo em "Todos": também rola para 380 e desmonta o indício sem trocar filtro.
      fireEvent.click(allButton);
      await waitFor(() => {
        expect(allButton.classList.contains("bg-slate-800")).toBe(true);
      });
      filterRow.scrollLeft = 372;
      fireEvent.scroll(filterRow);
      await screen.findByTestId("orders-filter-scroll-hint");
      scrollToSpy.mockClear();
      replaceMock.mockClear();

      fireEvent.focus(deliveredButton);
      expect(scrollToSpy).toHaveBeenCalledTimes(1);
      expect(scrollToSpy).toHaveBeenCalledWith({ left: 380 });
      expect(scrollToSpy.mock.contexts[0]).toBe(filterRow);
      expect(filterRow.scrollLeft).toBe(380);
      await waitFor(() => {
        expect(
          screen.queryByTestId("orders-filter-scroll-hint")
        ).not.toBeInTheDocument();
      });
      expect(allButton.classList.contains("bg-slate-800")).toBe(true);
      expect(replaceMock).not.toHaveBeenCalled();
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    } finally {
      restoreLayout();
      scrollToSpy.mockRestore();
    }
  });
});
