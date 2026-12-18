// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { getDoc, setDoc } from "firebase/firestore";
import { signOut } from "firebase/auth";
import { toast } from "sonner";
import AdminPage from "./page";

// Mesmo padrão de src/app/meu-pedido/page.test.tsx e
// src/components/admin/OrdersTab.test.tsx: objeto estável pro
// useSearchParams (evita loop infinito de efeito por identidade nova a
// cada render) com um URLSearchParams mutável por trás pra cada teste
// controlar `?view=`/`?aba=`.
const replaceMock = vi.fn();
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
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
  usePathname: () => "/admin",
}));

// Usuário autenticado e autorizado (whitelisted_staff ativo), pra passar
// direto pelos guards de auth do AdminPageContent.
const fakeUser = {
  uid: "u1",
  email: "dono@mixnovidades.com",
  emailVerified: true,
};

vi.mock("firebase/auth", async () => {
  const actual = await vi.importActual("firebase/auth");
  return {
    ...actual,
    onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
      cb(fakeUser);
      return () => {};
    },
    signOut: vi.fn(),
  };
});

vi.mock("firebase/firestore", async () => {
  const actual = await vi.importActual("firebase/firestore");
  // Snapshot já confirmado pelo servidor (products usa metadata/docChanges
  // para a prontidão da migração dos balões, #603).
  const emptySnapshot = {
    docs: [],
    docChanges: () => [],
    metadata: { fromCache: false, hasPendingWrites: false },
  };
  return {
    ...actual,
    collection: vi.fn(),
    query: vi.fn(),
    orderBy: vi.fn(),
    doc: vi.fn(),
    setDoc: vi.fn(),
    // Aceita as duas assinaturas: (ref, next[, error]) e
    // (ref, options, next[, error]).
    onSnapshot: (_ref: unknown, ...args: unknown[]) => {
      const cb = (typeof args[0] === "function" ? args[0] : args[1]) as (s: unknown) => void;
      // Cobre tanto os onSnapshot de coleção (products/categories, veem
      // {docs:[]}) quanto o de documento único (settings/balloons, vê
      // exists()/data()) — o admin não distingue no mock, cada callback só
      // usa a forma que precisa.
      cb({ ...emptySnapshot, exists: () => false, data: () => undefined });
      return () => {};
    },
    getDoc: vi.fn(async () => ({
      exists: () => true,
      data: () => ({ active: true }),
    })),
  };
});

vi.mock("@/lib/firebase", () => ({
  auth: {},
  db: {},
}));

// Mutável de propósito (issue #166): a maioria dos testes deste arquivo
// quer settings/general "ainda carregando" (null, comportamento default),
// mas o describe de baixo sobre o guard de salvar precisa simular a
// primeira leitura real chegando — sem isso não dá pra testar o botão
// "Salvar Configurações" saindo do estado desabilitado.
let mockGlobalSettings: import("@/types").StoreSettings | null = null;

vi.mock("@/providers/ThemeProvider", async () => {
  const actual = await vi.importActual("@/providers/ThemeProvider");
  return {
    ...actual,
    useGlobalSettings: () => mockGlobalSettings,
  };
});

// Abas pesadas (Firestore/forms próprios) substituídas por stubs — o que
// este teste cobre é a navegação (issue #76: uma barra única, deep-link
// via ?aba=/?view= preservado), não o conteúdo de cada aba.
vi.mock("@/components/admin/OrdersTab", () => ({
  OrdersTab: () => <div data-testid="orders-tab" />,
}));
vi.mock("@/components/admin/ProductsTab", () => ({
  ProductsTab: () => <div data-testid="products-tab" />,
}));
vi.mock("@/components/admin/SectionsTab", () => ({
  SectionsTab: () => <div data-testid="sections-tab" />,
}));
vi.mock("@/components/admin/BalloonsTab", () => ({
  BalloonsTab: () => <div data-testid="balloons-tab" />,
}));
vi.mock("@/components/admin/RibbonsTab", () => ({
  RibbonsTab: () => <div data-testid="ribbons-tab" />,
}));
vi.mock("@/components/admin/ConfigTab", () => ({
  ConfigTab: () => <div data-testid="config-tab" />,
}));
vi.mock("@/components/admin/NaturaTab", () => ({
  NaturaTab: () => <div data-testid="natura-tab" />,
}));
vi.mock("@/components/admin/ProductFormDialog", () => ({
  ProductFormDialog: () => null,
}));
vi.mock("@/components/admin/SuperAdminZone", () => ({
  SuperAdminZone: () => null,
}));

describe("AdminPage — carregamento (#819)", () => {
  it("mostra a mensagem de carregamento dentro da região de status", () => {
    render(AdminPage().props.fallback);

    expect(screen.getByRole("status").textContent).toBe("Carregando o painel…");
  });
});

describe("AdminPage — navegação unificada (issue #76) preserva ?aba=/?view=", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("view");
    params.delete("aba");
  });

  it("sem query params abre em Pedidos (default) — OrdersTab visível, sem abas de nível 2", async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("orders-tab")).toBeTruthy());
    expect(screen.queryByText("Produtos")).toBeNull();
  });

  it("?view=estoque abre direto em Gerenciar Estoque (aba Produtos por default)", async () => {
    params.set("view", "estoque");
    render(<AdminPage />);
    await waitFor(() =>
      expect(screen.getByTestId("products-tab")).toBeTruthy()
    );
    expect(
      screen.getByRole("button", { name: /gerenciar estoque/i }).getAttribute(
        "aria-current"
      )
    ).toBe("page");
  });

  it("?view=estoque&aba=fitas abre direto na aba Fitas (deep-link)", async () => {
    params.set("view", "estoque");
    params.set("aba", "fitas");
    render(<AdminPage />);
    await waitFor(() =>
      expect(screen.getByTestId("ribbons-tab")).toBeTruthy()
    );
  });

  it("?view=estoque&aba=baloes abre direto na aba Balões (deep-link)", async () => {
    params.set("view", "estoque");
    params.set("aba", "baloes");
    render(<AdminPage />);
    await waitFor(() =>
      expect(screen.getByTestId("balloons-tab")).toBeTruthy()
    );
  });

  it("clicar em 'Gerenciar Estoque' troca pra Estoque e grava ?view=estoque na URL", async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("orders-tab")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /gerenciar estoque/i }));

    await waitFor(() =>
      expect(screen.getByTestId("products-tab")).toBeTruthy()
    );
    expect(replaceMock).toHaveBeenCalledWith(
      expect.stringContaining("view=estoque"),
      { scroll: false }
    );
  });

  it("clicar na aba 'Fitas' (nível 2) grava ?aba=fitas na URL", async () => {
    params.set("view", "estoque");
    render(<AdminPage />);
    await waitFor(() =>
      expect(screen.getByTestId("products-tab")).toBeTruthy()
    );

    fireEvent.mouseDown(screen.getByRole("tab", { name: /fitas/i }), {
      button: 0,
    });

    await waitFor(() =>
      expect(screen.getByTestId("ribbons-tab")).toBeTruthy()
    );
    expect(replaceMock).toHaveBeenCalledWith(
      expect.stringContaining("aba=fitas"),
      { scroll: false }
    );
  });

  it("voltar de Estoque pra Pedidos limpa ?view=/?aba= da URL", async () => {
    params.set("view", "estoque");
    params.set("aba", "fitas");
    render(<AdminPage />);
    await waitFor(() =>
      expect(screen.getByTestId("ribbons-tab")).toBeTruthy()
    );

    fireEvent.click(screen.getByRole("button", { name: /^pedidos$/i }));

    await waitFor(() => expect(screen.getByTestId("orders-tab")).toBeTruthy());
    const lastCall = replaceMock.mock.calls.at(-1);
    expect(lastCall?.[0]).not.toMatch(/view=|aba=/);
  });
});

describe("AdminPage — guard do botão 'Salvar Configurações' (issue #166)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // O Salvar só aparece nas abas que editam configurações (#242).
    params.set("view", "estoque");
    params.set("aba", "config");
    mockGlobalSettings = null;
  });

  afterEach(() => {
    params.delete("view");
    params.delete("aba");
  });

  it("não aparece em Pedidos, onde não há o que salvar", async () => {
    params.delete("view");
    params.delete("aba");
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("orders-tab")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /salvar configurações/i })).toBeNull();
  });

  it("fica desabilitado enquanto settings/general ainda não chegou (useGlobalSettings null)", async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("config-tab")).toBeTruthy());

    const saveButton = screen.getByRole("button", {
      name: /salvar configurações/i,
    });
    expect(saveButton).toBeDisabled();
  });

  it("clicar desabilitado não chama setDoc — não sobrescreve o Firestore com o default vazio", async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("config-tab")).toBeTruthy());

    fireEvent.click(
      screen.getByRole("button", { name: /salvar configurações/i })
    );

    expect(setDoc).not.toHaveBeenCalled();
  });

  it("habilita depois que settings/general entrega a primeira leitura real", async () => {
    mockGlobalSettings = {
      id: "general",
      storeName: "Mix Novidades",
      whatsappNumber: "",
      theme: { primaryColor: "#0f172a", activeTheme: "default" },
      filters: { activeCategories: [], categoryOrder: [] },
      homeSections: [
        {
          id: "sec-1",
          title: "Destaques",
          type: "product_shelf",
          width: "full",
          source: { mode: "manual", productIds: ["p1"] },
          isActive: true,
        },
      ],
    };

    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("config-tab")).toBeTruthy());

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /salvar configurações/i })
      ).not.toBeDisabled()
    );
  });

  it("clicar habilitado salva o settings/general REAL recebido, não o default hardcoded", async () => {
    mockGlobalSettings = {
      id: "general",
      storeName: "Loja Real (do Firestore)",
      whatsappNumber: "5595999999999",
      theme: { primaryColor: "#0f172a", activeTheme: "default" },
      filters: { activeCategories: [], categoryOrder: [] },
      homeSections: [
        {
          id: "sec-1",
          title: "Destaques",
          type: "product_shelf",
          width: "full",
          source: { mode: "manual", productIds: ["p1"] },
          isActive: true,
        },
      ],
    };

    render(<AdminPage />);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /salvar configurações/i })
      ).not.toBeDisabled()
    );

    fireEvent.click(
      screen.getByRole("button", { name: /salvar configurações/i })
    );

    await waitFor(() => expect(setDoc).toHaveBeenCalled());
    const generalCallArgs = (setDoc as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (call) => (call[1] as { homeSections?: unknown[] })?.homeSections
    );
    expect(generalCallArgs?.[1]).toMatchObject({
      storeName: "Loja Real (do Firestore)",
      homeSections: [expect.objectContaining({ id: "sec-1" })],
    });
  });
});

vi.mock("sonner", async () => {
  const actual = await vi.importActual<typeof import("sonner")>("sonner");
  return { ...actual, toast: { ...actual.toast, success: vi.fn(), error: vi.fn() } };
});

describe("AdminPage — guard de login (whitelist de funcionários)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("view");
    params.delete("aba");
  });

  // Volta ao default do mock de cima (staff ativo) pra não vazar pros
  // outros describes.
  afterEach(() => {
    vi.mocked(getDoc).mockImplementation(async () => ({
      exists: () => true,
      data: () => ({ active: true }),
    }) as never);
    vi.restoreAllMocks();
  });

  it("e-mail fora da whitelist: avisa 'não consta', desloga e volta pra home", async () => {
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    } as never);

    render(<AdminPage />);

    await waitFor(() => expect(signOut).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/não consta na lista/i)
    );
    expect(replaceMock).toHaveBeenCalledWith("/");
    expect(screen.queryByTestId("orders-tab")).toBeNull();
  });

  it("falha ao consultar o Firestore: avisa que não deu pra verificar e desloga", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getDoc).mockRejectedValue(
      Object.assign(new Error("offline"), { code: "unavailable" })
    );

    render(<AdminPage />);

    await waitFor(() => expect(signOut).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/não foi possível verificar seu acesso/i)
    );
    expect(screen.queryByTestId("orders-tab")).toBeNull();
  });
});

describe("AdminPage — cabeçalho com botão Mais opções visível (#734)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("view");
    params.delete("aba");
  });

  it("exibe nome visível e acessível no botão de mais opções com altura >= 44px ao lado de Ver Loja e Sair", async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("orders-tab")).toBeTruthy());

    const moreButton = screen.getByRole("button", { name: /mais opções/i });
    expect(moreButton.getAttribute("aria-label")).toBe("Mais opções");
    expect(moreButton.textContent?.trim()).toBe("Mais opções");
    expect(moreButton.className).toMatch(/\bh-11\b/);
    expect(moreButton.className).not.toMatch(/\bsize-(?:9|11)\b/);

    expect(screen.getByRole("link", { name: /ver loja/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^sair$/i })).toBeTruthy();
  });

  it("mantém 'Mais' visível em telas estreitas e oculta só 'opções' com hidden sm:inline (#734)", async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("orders-tab")).toBeTruthy());

    const moreButton = screen.getByRole("button", { name: /mais opções/i });
    const hiddenSpans = Array.from(moreButton.querySelectorAll("span")).filter(
      (span) => span.classList.contains("hidden")
    );
    expect(hiddenSpans).toHaveLength(1);

    const suffixSpan = hiddenSpans[0];
    expect(suffixSpan.classList.contains("hidden")).toBe(true);
    expect(suffixSpan.classList.contains("sm:inline")).toBe(true);
    expect(suffixSpan.textContent?.trim()).toBe("opções");

    const narrowClone = moreButton.cloneNode(true) as HTMLElement;
    narrowClone
      .querySelectorAll("svg, .hidden, .sr-only")
      .forEach((el) => el.remove());
    expect(narrowClone.textContent?.trim()).toBe("Mais");
  });
});

describe("AdminPage — compactação mobile do topo preservando md+ (#740)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("view");
    params.delete("aba");
  });

  it("compacta espaçamento, padding e botão Lançar produtos no celular mantendo md+ e todas as ações", async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId("orders-tab")).toBeTruthy());

    const heading = screen.getByRole("heading", { name: "Painel Mix Novidades" });
    const headerCard = heading.parentElement?.parentElement;
    expect(headerCard).not.toBeNull();
    expect(headerCard?.classList.contains("p-4")).toBe(true);
    expect(headerCard?.classList.contains("md:p-6")).toBe(true);
    expect(headerCard?.classList.contains("gap-3")).toBe(true);
    expect(headerCard?.classList.contains("md:gap-4")).toBe(true);
    expect(headerCard?.classList.contains("flex-col")).toBe(true);
    expect(headerCard?.classList.contains("md:flex-row")).toBe(true);

    const pageContainer = headerCard?.parentElement;
    expect(pageContainer).not.toBeNull();
    expect(pageContainer?.classList.contains("space-y-4")).toBe(true);
    expect(pageContainer?.classList.contains("md:space-y-6")).toBe(true);
    expect(pageContainer?.classList.contains("space-y-6")).toBe(false);

    const launchLink = screen.getByRole("link", { name: /lançar produtos/i });
    expect(launchLink.getAttribute("href")).toBe("/admin/lancamento");
    expect(launchLink.classList.contains("h-11")).toBe(true);
    expect(launchLink.classList.contains("w-auto")).toBe(true);
    expect(launchLink.classList.contains("flex-1")).toBe(true);
    expect(launchLink.classList.contains("text-sm")).toBe(true);
    expect(launchLink.classList.contains("w-full")).toBe(false);
    expect(launchLink.classList.contains("h-12")).toBe(false);
    expect(launchLink.classList.contains("text-base")).toBe(false);
    expect(launchLink.classList.contains("md:flex-none")).toBe(true);
    // Classes md: redundantes com a base (h-11, w-auto, text-sm) removidas (#745).
    expect(launchLink.classList.contains("md:h-11")).toBe(false);
    expect(launchLink.classList.contains("md:w-auto")).toBe(false);
    expect(launchLink.classList.contains("md:text-sm")).toBe(false);

    // Nenhuma ação do cabeçalho foi escondida no celular.
    expect(screen.getByRole("link", { name: /ver loja/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^sair$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /mais opções/i })).toBeTruthy();
  });
});
