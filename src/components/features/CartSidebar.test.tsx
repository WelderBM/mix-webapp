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
const updateQuantityMock = vi.fn();
const closeCartMock = vi.fn();
const clearCartMock = vi.fn();
const getCartTotalMock = vi.fn(() => 15);

vi.mock("@/store/cartStore", () => ({
  useCartStore: () => ({
    items: [cartItem],
    isCartOpen: true,
    closeCart: closeCartMock,
    removeItem: removeItemMock,
    updateQuantity: updateQuantityMock,
    getCartTotal: getCartTotalMock,
    clearCart: clearCartMock,
  }),
}));

// Catálogo da loja trocável por teste (ex.: produto recém-publicado que
// ainda não está na cópia carregada).
const { productState, fetchProductsMock, ensureProductsMock } = vi.hoisted(() => ({
  productState: {
    allProducts: [] as unknown[],
    isLoading: false,
    error: null as string | null,
  },
  fetchProductsMock: vi.fn(),
  ensureProductsMock: vi.fn(async () => {}),
}));
vi.mock("@/store/productStore", () => {
  const useProductStore = () => ({ getProductById: vi.fn(), ...productState });
  useProductStore.getState = () => ({
    fetchProducts: fetchProductsMock,
    ensureProducts: ensureProductsMock,
    allProducts: productState.allProducts,
    error: productState.error,
  });
  return { useProductStore };
});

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
    productState.allProducts = [cartItem.product];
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

describe("CartSidebar — produto publicado depois de a loja abrir", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    productState.allProducts = [cartItem.product];
  });

  it("produto fora da cópia do catálogo: recarrega o catálogo uma vez antes de acusar", () => {
    productState.allProducts = [];
    const { rerender } = render(<CartSidebar />);
    rerender(<CartSidebar />);
    expect(fetchProductsMock).toHaveBeenCalledTimes(1);
  });

  it("produto já no catálogo: não recarrega", () => {
    render(<CartSidebar />);
    expect(fetchProductsMock).not.toHaveBeenCalled();
  });
});

describe("CartSidebar — finalizar antes de o catálogo chegar (#399)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (window as any).open = vi.fn();
  });

  it("espera a leitura e barra item que saiu de venda", async () => {
    const sonner = await import("sonner");
    productState.allProducts = [];
    productState.isLoading = true;
    // a leitura termina sem o produto do carrinho (desativado nesse meio tempo)
    ensureProductsMock.mockImplementationOnce(async () => {
      productState.allProducts = [];
      productState.isLoading = false;
    });
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => expect(ensureProductsMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(sonner.toast.error).toHaveBeenCalledWith(
        expect.stringContaining("não está mais disponível")
      )
    );
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("espera a leitura e segue quando o item continua à venda", async () => {
    productState.allProducts = [];
    productState.isLoading = true;
    ensureProductsMock.mockImplementationOnce(async () => {
      productState.allProducts = [cartItem.product];
      productState.isLoading = false;
    });
    render(<CartSidebar />);
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    productState.isLoading = false;
  });
});

describe("CartSidebar — leitura do catálogo falhou (#419)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (window as any).open = vi.fn();
  });
  afterEach(() => {
    productState.error = null;
    productState.isLoading = false;
  });

  it("não marca o item como indisponível e grava o pedido mesmo assim", async () => {
    const sonner = await import("sonner");
    productState.allProducts = [];
    productState.isLoading = false;
    productState.error = "Falha ao carregar produtos.";
    render(<CartSidebar />);
    expect(screen.queryByText(/não está mais disponível/)).toBeNull();
    fillContact();
    fireEvent.click(screen.getByText("Finalizar Pedido"));

    // tenta ler de novo antes de desistir de conferir
    await waitFor(() => expect(fetchProductsMock).toHaveBeenCalled());
    await waitFor(() => expect(addDocMock).toHaveBeenCalledTimes(1));
    expect(sonner.toast.info).toHaveBeenCalledWith(
      expect.stringContaining("Não consegui conferir o estoque")
    );
    expect(sonner.toast.error).not.toHaveBeenCalledWith(
      expect.stringContaining("não está mais disponível")
    );
  });

  it("com nome vazio, avisa só do nome (o aviso de estoque espera o formulário)", async () => {
    const sonner = await import("sonner");
    productState.allProducts = [];
    productState.error = "Falha ao carregar produtos.";
    render(<CartSidebar />);
    fireEvent.click(screen.getByText("Finalizar Pedido"));
    await waitFor(() =>
      expect(sonner.toast.warning).toHaveBeenCalledWith("Por favor, digite seu nome.")
    );
    expect(sonner.toast.info).not.toHaveBeenCalled();
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it("se a nova leitura der certo, volta a conferir e barra item fora de venda", async () => {
    const sonner = await import("sonner");
    productState.allProducts = [];
    productState.error = "Falha ao carregar produtos.";
    fetchProductsMock.mockImplementationOnce(async () => {
      productState.error = null;
      productState.allProducts = [{ id: "outro", name: "Outro", price: 5 }];
    });
    render(<CartSidebar />);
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
