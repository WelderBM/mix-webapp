// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CartSidebar } from "./CartSidebar";
import * as firestore from "firebase/firestore";

// Mock Firebase. vi.mock() é hoisted acima das declarações const do módulo,
// então addDocMock precisa ser criado dentro de vi.hoisted() pra existir
// no momento em que a factory abaixo roda.
const { addDocMock } = vi.hoisted(() => ({
  addDocMock: vi.fn(async (_ref: any, data: any) => ({
    id: "order-abc12345",
  })),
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

vi.mock("@/lib/firebase", () => ({
  db: {},
}));

const pushMock = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

// Mock Sonner
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

// Um item SIMPLE com preço já resolvido — suficiente pra passar pelo guard
// de item indisponível (getCartItemUnavailableReason) sem precisar simular
// o catálogo inteiro do productStore.
const cartItem = {
  cartId: "cart-1",
  type: "SIMPLE" as const,
  quantity: 1,
  product: {
    id: "prod-1",
    name: "Balão Metalizado",
    price: 15,
    type: "DEFAULT",
    disabled: false,
  },
};

const removeItemMock = vi.fn();
const removeItemsMock = vi.fn();
const updateQuantityMock = vi.fn();
const closeCartMock = vi.fn();
const clearCartMock = vi.fn();
// Itens do carrinho, trocáveis por teste (resetados no beforeEach global).
const cartState: { items: any[] } = { items: [cartItem] };

// Ações do store são mocks, mas o `knownLive` (o que as leituras do catálogo
// já confirmaram, item 5) usa um zustand de verdade: o CartSidebar grava nele
// e relê com getState() depois das esperas do checkout.
vi.mock("@/store/cartStore", async () => {
  const { create } = await import("zustand");
  const { buildKnownLiveProducts } = await import("@/lib/cart-pricing");
  const live = create<{ knownLive: Record<string, any> }>()(() => ({ knownLive: {} }));
  const recordLiveProducts = (ids: string[], products: any[]) =>
    live.setState((s) => ({
      knownLive: { ...s.knownLive, ...buildKnownLiveProducts(ids, products) },
    }));
  // Token de geração: aqui não importa a ordem (o store real é testado no
  // CartSidebar.race.test e no cartStore.test).
  let gen = 0;
  const beginLiveRead = () => ++gen;
  const snapshot = () => ({
    items: cartState.items,
    isCartOpen: true,
    closeCart: closeCartMock,
    removeItem: removeItemMock,
    removeItems: removeItemsMock,
    updateQuantity: updateQuantityMock,
    clearCart: clearCartMock,
    knownLive: live.getState().knownLive,
    recordLiveProducts,
    beginLiveRead,
  });
  const useCartStore: any = () => {
    live((s) => s.knownLive);
    return snapshot();
  };
  useCartStore.getState = snapshot;
  useCartStore.__resetKnownLive = () => live.setState({ knownLive: {} });
  return { useCartStore };
});

beforeEach(async () => {
  cartState.items = [cartItem];
  const { useCartStore } = await import("@/store/cartStore");
  (useCartStore as any).__resetKnownLive();
});

// Produtos do carrinho lidos por id (#399), trocáveis por teste:
// `products: null` simula a leitura falhando (#419).
const { liveState, fetchLiveMock } = vi.hoisted(() => {
  const liveState = { products: [] as unknown[] | null };
  return {
    liveState,
    fetchLiveMock: vi.fn(async (_ids: string[]): Promise<any[]> => {
      if (liveState.products == null) throw new Error("Falha ao carregar produtos.");
      return liveState.products;
    }),
  };
});
vi.mock("@/lib/cartLiveProducts", () => ({
  cartProductIds: (items: any[]) =>
    [...new Set(items.filter((i) => i.type === "SIMPLE" && i.product?.id).map((i) => i.product.id))],
  fetchLiveCartProducts: fetchLiveMock,
}));

window.HTMLElement.prototype.scrollIntoView = vi.fn();
// Radix Dialog/Sheet consulta hasPointerCapture em ambientes sem ponteiro real.
if (!window.HTMLElement.prototype.hasPointerCapture) {
  window.HTMLElement.prototype.hasPointerCapture = vi.fn(() => false) as any;
}

// Os <Label> deste componente não têm htmlFor associado ao <Input>
// correspondente (gap pré-existente, não introduzido nesta issue — ver
// achado fora de escopo no relatório final). getByLabelText não funciona
// aqui; usamos placeholder, que já é a query usada nos campos de endereço.
function fillContact() {
  fireEvent.change(screen.getByPlaceholderText("Digite seu nome"), {
    target: { value: "Maria Silva" },
  });
  fireEvent.change(screen.getByPlaceholderText("(99) 99999-9999"), {
    target: { value: "95999998888" },
  });
}

describe("CartSidebar — progressive disclosure do checkout (#72)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    liveState.products = [cartItem.product];
    localStorage.clear();
    (window as any).open = vi.fn();
  });

  it("caminho Retirar + PIX mostra só os campos essenciais, sem endereço nem 'para quem paga'", () => {
    render(<CartSidebar />);

    expect(screen.getByPlaceholderText("Digite seu nome")).toBeTruthy();
    expect(screen.getByPlaceholderText("(99) 99999-9999")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Retirar" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Entrega" })).toBeTruthy();
    expect(screen.getByText("Forma de Pagamento")).toBeTruthy();

    // Retirada é o padrão inicial — bloco de endereço e "para quem paga"
    // não devem existir na árvore até o usuário escolher Entrega.
    expect(screen.queryByText("CEP")).toBeNull();
    expect(screen.queryByText("Ponto de referência (Opcional)")).toBeNull();
    expect(screen.queryByText(/Entrega por motoboy/)).toBeNull();
  });

  it("selecionar Entrega revela endereço estruturado e o aviso da corrida do motoboy (#346)", () => {
    render(<CartSidebar />);

    fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));

    expect(screen.getByText("CEP")).toBeTruthy();
    expect(screen.getByText("Número")).toBeTruthy();
    expect(screen.getByText("Rua")).toBeTruthy();
    expect(screen.getByText("Bairro")).toBeTruthy();
    expect(screen.getByText("Ponto de referência (Opcional)")).toBeTruthy();
    expect(screen.getByText(/Entrega por motoboy/)).toBeTruthy();
    // Na entrega não há pergunta "para quem paga": sai da forma de pagamento.
    expect(screen.queryByText("Para quem você vai realizar o pagamento?")).toBeNull();
  });

  it("selecionar Dinheiro revela 'Troco para quanto?' e viaja no payload", async () => {
    render(<CartSidebar />);

    expect(screen.queryByText("Troco para quanto? (Opcional)")).toBeNull();

    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: /Dinheiro/ }));

    const changeInput = await screen.findByPlaceholderText("Ex: R$ 50");
    fireEvent.change(changeInput, { target: { value: "50" } });

    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));

    const payload = addDocMock.mock.calls[0][1];
    expect(payload.paymentMethod).toBe("cash");
    expect(payload.changeFor).toBe("50");
    expect(payload.pixPaymentDestination).toBeNull();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(expect.stringMatching(/^\/meu-pedido\?id=.+&novo=1$/)));
    expect(window.open).not.toHaveBeenCalled();
  });

  it("envio sem contato devolve o foco ao início da seção e rola só o carrinho", async () => {
    const { toast } = await import("sonner");
    render(<CartSidebar />);

    const contact = screen.getByRole("group", { name: "Dados de contato" });
    const scrollContainer = contact.closest<HTMLElement>(".overflow-y-auto")!;
    const scroll = vi.spyOn(scrollContainer, "scrollTo").mockImplementation(() => {});
    const pageScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const matchMedia = vi.spyOn(window, "matchMedia");
    const focus = vi.spyOn(contact, "focus");
    try {
      scrollContainer.scrollTop = 60;
      vi.spyOn(contact, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 430, 320, 150));
      vi.spyOn(scrollContainer, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 120, 360, 320));

      const submit = screen.getByRole("button", { name: "Finalizar Pedido" });
      submit.focus();
      fireEvent.click(submit);

      await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Por favor, digite seu nome."));
      expect(document.activeElement).toBe(contact);
      expect(contact.tabIndex).toBe(-1);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
      expect(scroll).toHaveBeenCalledWith({ top: 354, behavior: "smooth" });
      expect(pageScroll).not.toHaveBeenCalled();
      expect(addDocMock).not.toHaveBeenCalled();
    } finally {
      pageScroll.mockRestore();
      matchMedia.mockRestore();
    }
  });

  it("telefone ausente mantém o nome e respeita movimento reduzido ao voltar ao contato", async () => {
    const { toast } = await import("sonner");
    render(<CartSidebar />);
    const contact = screen.getByRole("group", { name: "Dados de contato" });
    const scroll = vi.spyOn(contact.closest<HTMLElement>(".overflow-y-auto")!, "scrollTo").mockImplementation(() => {});
    const originalMatchMedia = window.matchMedia.bind(window);
    const reducedMotion = vi.spyOn(window, "matchMedia").mockImplementation((query) =>
      query === "(prefers-reduced-motion: reduce)"
        ? Object.defineProperty(originalMatchMedia(query), "matches", { value: true })
        : originalMatchMedia(query)
    );
    try {
      const name = screen.getByRole("textbox", { name: /Seu Nome/ }) as HTMLInputElement;
      fireEvent.change(name, { target: { value: "Maria Silva" } });
      fireEvent.click(screen.getByRole("button", { name: "Finalizar Pedido" }));

      await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(
        "Digite seu WhatsApp com DDD, ex.: (95) 98424-4194."
      ));
      expect(document.activeElement).toBe(contact);
      expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: "instant" }));
      expect(name.value).toBe("Maria Silva");
      expect(addDocMock).not.toHaveBeenCalled();
    } finally {
      reducedMotion.mockRestore();
    }
  });

  it("bloqueia o envio se o telefone não for preenchido, mesmo em Retirar", async () => {
    const sonner = await import("sonner");
    render(<CartSidebar />);

    fireEvent.change(screen.getByPlaceholderText("Digite seu nome"), {
      target: { value: "Maria Silva" },
    });
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => {
      expect(sonner.toast.warning).toHaveBeenCalledWith(
        "Digite seu WhatsApp com DDD, ex.: (95) 98424-4194."
      );
    });
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("bloqueia telefone sem DDD: a loja não conseguiria chamar o cliente (revisão do #389)", async () => {
    const sonner = await import("sonner");
    render(<CartSidebar />);

    fireEvent.change(screen.getByPlaceholderText("Digite seu nome"), {
      target: { value: "Maria Silva" },
    });
    fireEvent.change(screen.getByPlaceholderText("(99) 99999-9999"), {
      target: { value: "98424419" },
    });
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => {
      expect(sonner.toast.warning).toHaveBeenCalledWith(
        "Digite seu WhatsApp com DDD, ex.: (95) 98424-4194."
      );
    });
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("exige endereço completo só quando Entrega está selecionado", async () => {
    const sonner = await import("sonner");
    render(<CartSidebar />);

    fillContact();
    fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));
    // Não preenche Rua/Número/Bairro.
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => {
      expect(sonner.toast.warning).toHaveBeenCalledWith(
        "Por favor, preencha o endereço completo (Rua, Número e Bairro)."
      );
    });
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("mantém o botão com nome acessível enquanto envia o pedido", async () => {
    addDocMock.mockImplementationOnce(() => new Promise(() => {}));
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar Pedido" }));

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    const button = screen.getByRole("button", { name: "Enviando pedido…" });
    expect(button.textContent).toContain("Enviando pedido…");
    expect(button.hasAttribute("disabled")).toBe(true);
  });

  it("payload de Retirar + PIX não carrega pixPaymentDestination nem changeFor", async () => {
    render(<CartSidebar />);

    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));

    const payload = addDocMock.mock.calls[0][1];
    expect(payload.deliveryMethod).toBe("pickup");
    expect(payload.pixPaymentDestination).toBeNull();
    expect(payload.changeFor).toBeNull();
    expect(payload.address).toBeNull();
    expect(payload.addressDetails).toBeNull();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(expect.stringMatching(/^\/meu-pedido\?id=.+&novo=1$/)));
    expect(window.open).not.toHaveBeenCalled();
  });

  it("pedido de Entrega carrega endereço estruturado (não em Observação)", async () => {
    render(<CartSidebar />);

    fillContact();
    fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));

    fireEvent.change(screen.getByPlaceholderText("Nome da rua"), {
      target: { value: "Rua das Flores" },
    });
    fireEvent.change(screen.getByPlaceholderText("Nº"), {
      target: { value: "123" },
    });
    fireEvent.change(screen.getByPlaceholderText("Bairro"), {
      target: { value: "Centro" },
    });
    fireEvent.change(
      screen.getByPlaceholderText("Ex: Perto do mercado, portão azul..."),
      { target: { value: "Portão verde" } }
    );

    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));

    const payload = addDocMock.mock.calls[0][1];
    expect(payload.address).toBe("Rua das Flores, 123, Centro - Boa Vista");
    expect(payload.addressDetails).toMatchObject({
      street: "Rua das Flores",
      number: "123",
      neighborhood: "Centro",
      reference: "Portão verde",
    });
    // Observação continua vazia — endereço não foi empurrado pra lá.
    expect(payload.observation).toBeNull();
    // Entrega + Pix (#346): paga à loja o pedido + a corrida.
    expect(payload.pixPaymentDestination).toBe("store");

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(expect.stringMatching(/^\/meu-pedido\?id=.+&novo=1$/)));
    expect(window.open).not.toHaveBeenCalled();
  });

  it("Entrega não oferece cartão (#346)", async () => {
    render(<CartSidebar />);
    fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));
    fireEvent.click(screen.getByRole("combobox"));
    const credit = await screen.findByRole("option", { name: /Cartão de Crédito/ });
    expect(credit.getAttribute("aria-disabled")).toBe("true");
  });

  it("Entrega não oferece cartão nem com o campo antigo cardOnDelivery salvo (#450)", async () => {
    const { useSettingsStore } = await import("@/store/settingsStore");
    const before = useSettingsStore.getState().settings;
    useSettingsStore.setState({ settings: { ...before, payment: { cardOnDelivery: true } } as any });
    try {
      render(<CartSidebar />);
      fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));
      fireEvent.click(screen.getByRole("combobox"));
      const credit = await screen.findByRole("option", { name: /Cartão de Crédito/ });
      expect(credit.getAttribute("aria-disabled")).toBe("true");
      const debit = screen.getByRole("option", { name: /Cartão de Débito/ });
      expect(debit.getAttribute("aria-disabled")).toBe("true");
    } finally {
      useSettingsStore.setState({ settings: before });
    }
  });
});

describe("CartSidebar — sugestão de Retirada em CEP fora de Boa Vista (#161)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (window as any).open = vi.fn();
  });

  async function digitarCep(cepValue: string) {
    const cepInput = screen.getByPlaceholderText("00000-000");
    fireEvent.change(cepInput, { target: { value: cepValue } });
    fireEvent.blur(cepInput);
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  }

  it("anuncia a busca de endereço enquanto a consulta de CEP está pendente", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    try {
      render(<CartSidebar />);
      fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));
      await digitarCep("69314-543");

      expect(screen.getByText("Buscando endereço…").getAttribute("role")).toBe("status");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("CEP fora de Boa Vista mostra o botão 'Retirar na loja', além do aviso", async () => {
    global.fetch = vi.fn(async () => ({
      json: async () => ({
        erro: false,
        logradouro: "Av. Getúlio Vargas",
        bairro: "Centro",
        localidade: "Manaus",
        uf: "AM",
      }),
    })) as any;

    render(<CartSidebar />);
    fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));

    await digitarCep("69000-000");

    expect(
      await screen.findByText(/Não entregamos nesse CEP/i)
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Retirar na loja" })
    ).toBeTruthy();
  });

  it("CEP válido de Boa Vista NÃO mostra o botão de trocar pra Retirada", async () => {
    global.fetch = vi.fn(async () => ({
      json: async () => ({
        erro: false,
        logradouro: "Rua Floriano Peixoto",
        bairro: "Centro",
        localidade: "Boa Vista",
        uf: "RR",
      }),
    })) as any;

    render(<CartSidebar />);
    fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));

    await digitarCep("69301-000");

    await waitFor(() =>
      expect(screen.getByPlaceholderText("Nome da rua")).toHaveValue(
        "Rua Floriano Peixoto"
      )
    );
    expect(
      screen.queryByRole("button", { name: "Retirar na loja" })
    ).toBeNull();
  });

  it("clicar em 'Retirar na loja' muda deliveryMethod pra pickup e oculta os campos de endereço", async () => {
    global.fetch = vi.fn(async () => ({
      json: async () => ({
        erro: false,
        logradouro: "",
        bairro: "",
        localidade: "Manaus",
        uf: "AM",
      }),
    })) as any;

    render(<CartSidebar />);
    fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));
    await digitarCep("69000-000");

    const pickupButton = await screen.findByRole("button", {
      name: "Retirar na loja",
    });
    fireEvent.click(pickupButton);

    expect(screen.getByRole("radio", { name: "Retirar" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    expect(screen.getByRole("radio", { name: "Entrega" })).toHaveAttribute(
      "aria-checked",
      "false"
    );
    // Bloco condicional de Entrega inteiro (CEP, Rua, Bairro, botão) some —
    // é o mesmo bloco que hospedava o próprio CTA (#161).
    expect(screen.queryByPlaceholderText("00000-000")).toBeNull();
    expect(screen.queryByPlaceholderText("Nome da rua")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Retirar na loja" })
    ).toBeNull();
  });

  it("nome e telefone já preenchidos sobrevivem à troca pra Retirada via CTA", async () => {
    global.fetch = vi.fn(async () => ({
      json: async () => ({
        erro: false,
        logradouro: "",
        bairro: "",
        localidade: "Manaus",
        uf: "AM",
      }),
    })) as any;

    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByRole("radio", { name: "Entrega" }));
    await digitarCep("69000-000");

    const pickupButton = await screen.findByRole("button", {
      name: "Retirar na loja",
    });
    fireEvent.click(pickupButton);

    expect(screen.getByPlaceholderText("Digite seu nome")).toHaveValue(
      "Maria Silva"
    );
    expect(screen.getByPlaceholderText("(99) 99999-9999")).toHaveValue(
      "(95) 99999-8888"
    );
  });
});

describe("CartSidebar — produtos do carrinho lidos por id (#399)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (window as any).open = vi.fn();
    liveState.products = [cartItem.product];
  });

  it("ao abrir, lê só os ids dos itens do carrinho, não o catálogo", async () => {
    render(<CartSidebar />);
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledWith(["prod-1"]));
  });

  it("item que saiu de venda aparece como indisponível depois da leitura", async () => {
    liveState.products = [];
    render(<CartSidebar />);
    // O motivo aparece no resumo do topo e na própria linha (item 5).
    expect(
      await screen.findByText(/não está mais disponível.*Remova pra continuar/)
    ).toBeTruthy();
  });

  it("no checkout relê por id e barra item que saiu de venda", async () => {
    const sonner = await import("sonner");
    render(<CartSidebar />);
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    // desativado entre abrir o carrinho e finalizar
    liveState.products = [];
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() =>
      expect(sonner.toast.error).toHaveBeenCalledWith(
        expect.stringContaining("não está mais disponível")
      )
    );
    expect(fetchLiveMock).toHaveBeenCalledTimes(2);
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("finalizar antes de a primeira leitura chegar: confere com a leitura do checkout", async () => {
    // a leitura da abertura nunca termina; a do checkout responde
    fetchLiveMock.mockImplementationOnce(() => new Promise(() => {}));
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
  });
});

describe("CartSidebar — leitura dos produtos falhou (#419)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (window as any).open = vi.fn();
  });
  afterEach(() => {
    liveState.products = [cartItem.product];
  });

  it("não marca o item como indisponível e grava o pedido mesmo assim", async () => {
    const sonner = await import("sonner");
    liveState.products = null;
    render(<CartSidebar />);
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/não está mais disponível/)).toBeNull();
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    // abertura + duas tentativas no checkout antes de desistir de conferir
    expect(fetchLiveMock).toHaveBeenCalledTimes(3);
    expect(sonner.toast.info).toHaveBeenCalledWith(
      expect.stringContaining("Não consegui conferir o estoque")
    );
    expect(sonner.toast.error).not.toHaveBeenCalledWith(
      expect.stringContaining("não está mais disponível")
    );
  });

  it("com nome vazio, avisa só do nome (o aviso de estoque espera o formulário)", async () => {
    const sonner = await import("sonner");
    liveState.products = null;
    render(<CartSidebar />);
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() =>
      expect(sonner.toast.warning).toHaveBeenCalledWith("Por favor, digite seu nome.")
    );
    expect(sonner.toast.info).not.toHaveBeenCalled();
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("se a nova tentativa der certo, volta a conferir e barra item fora de venda", async () => {
    const sonner = await import("sonner");
    liveState.products = null;
    render(<CartSidebar />);
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    // 1ª leitura do checkout falha; a 2ª volta sem o produto do carrinho
    fetchLiveMock.mockImplementationOnce(async () => {
      throw new Error("rede");
    });
    fetchLiveMock.mockImplementationOnce(async () => [{ id: "outro", name: "Outro", price: 5 }]);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() =>
      expect(sonner.toast.error).toHaveBeenCalledWith(
        expect.stringContaining("não está mais disponível")
      )
    );
    expect(addDocMock).not.toHaveBeenCalled();
  });
});

describe("CartSidebar — item 5: indisponíveis no carrinho", () => {
  const outItem = {
    cartId: "cart-2",
    type: "SIMPLE" as const,
    quantity: 1,
    product: { id: "prod-2", name: "Vela Dourada", price: 20, type: "DEFAULT", disabled: false, inStock: false },
  };
  const goneItem = {
    cartId: "cart-3",
    type: "SIMPLE" as const,
    quantity: 2,
    product: { id: "prod-3", name: "Caneca Azul", price: 30, type: "DEFAULT", disabled: false },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (window as any).open = vi.fn();
    liveState.products = [cartItem.product, outItem.product];
  });

  it("M3: resumo no topo com contagem, lista dos bloqueados e remoção coletiva explícita", async () => {
    cartState.items = [cartItem, outItem, goneItem];
    render(<CartSidebar />);
    // prod-3 não volta na leitura → confirmado fora de venda
    expect(await screen.findByText("2 itens indisponíveis no carrinho")).toBeTruthy();
    const summary = document.getElementById("cart-unavailable-summary")!;
    expect(summary.textContent).toContain("Vela Dourada está esgotado no momento.");
    expect(summary.textContent).toContain("Caneca Azul não está mais disponível para venda.");
    expect(summary.textContent).not.toContain("Balão Metalizado");

    fireEvent.click(screen.getByText("Remover itens indisponíveis"));
    expect(removeItemsMock).toHaveBeenCalledWith(["cart-2", "cart-3"]);
    expect(removeItemMock).not.toHaveBeenCalled();
  });

  it("M3: finalizar aparece desabilitado e sinalizado com indisponível conhecido; '+' da linha trava", () => {
    cartState.items = [cartItem, outItem];
    render(<CartSidebar />);
    const finish = screen.getByText("Finalizar Pedido").closest("button")!;
    expect(finish.getAttribute("aria-disabled")).toBe("true");
    expect(finish.getAttribute("aria-describedby")).toBe("cart-checkout-blocked");
    expect(screen.getByText("Remova os itens indisponíveis para finalizar.")).toBeTruthy();

    const plus = screen.getAllByLabelText("Aumentar quantidade");
    expect((plus[0] as HTMLButtonElement).disabled).toBe(false);
    expect((plus[1] as HTMLButtonElement).disabled).toBe(true);
  });

  it("sem indisponíveis: sem resumo e botão sem sinalização", async () => {
    render(<CartSidebar />);
    await waitFor(() => expect(fetchLiveMock).toHaveBeenCalledTimes(1));
    expect(document.getElementById("cart-unavailable-summary")).toBeNull();
    const finish = screen.getByText("Finalizar Pedido").closest("button")!;
    expect(finish.getAttribute("aria-disabled")).toBeNull();
  });

  it("aviso usa o tratamento visual da identidade (#FDECEC + vermelho escuro), sem roxo/rosa", () => {
    cartState.items = [cartItem, outItem];
    render(<CartSidebar />);
    const summary = document.getElementById("cart-unavailable-summary")!;
    expect(summary.className).toContain("bg-[#FDECEC]");
    expect(summary.className).toContain("text-[#6B0F1A]");
    expect(summary.className).not.toMatch(/purple|pink|violet|fuchsia/);
    const lineNotice = screen.getByText(/Remova pra continuar/);
    expect(lineNotice.className).toContain("bg-[#FDECEC]");
    expect(lineNotice.className).toContain("text-[#6B0F1A]");
  });

  it("linha indisponível fica fora do total exibido", () => {
    cartState.items = [cartItem, outItem];
    render(<CartSidebar />);
    const totalLabel = screen.getByText("Total");
    expect(totalLabel.nextElementSibling?.textContent).toMatch(/15,00/);
  });

  it("B1: catálogo confirma esgotado na abertura → releituras do checkout falham → addDoc NÃO ocorre", async () => {
    const sonner = await import("sonner");
    liveState.products = [{ ...cartItem.product, inStock: false }];
    render(<CartSidebar />);
    expect(await screen.findByText(/esgotado no momento.*Remova pra continuar/)).toBeTruthy();

    liveState.products = null; // as duas leituras do checkout falham
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() =>
      expect(sonner.toast.error).toHaveBeenCalledWith(expect.stringContaining("esgotado"))
    );
    expect(fetchLiveMock).toHaveBeenCalledTimes(3);
    expect(addDocMock).not.toHaveBeenCalled();
  });
});
