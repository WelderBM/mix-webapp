// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TrackOrderContent } from "./page";
import * as firestore from "firebase/firestore";

// Mock Next.js Navigation
const replaceMock = vi.fn();
const params = new URLSearchParams();

// Create a stable object for useSearchParams to avoid useEffect infinite loops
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
  useRouter: () => ({
    replace: replaceMock,
  }),
}));

// Mock Firebase
vi.mock("firebase/firestore", async () => {
  const actual = await vi.importActual("firebase/firestore");
  return {
    ...actual,
    doc: vi.fn(),
    onSnapshot: vi.fn(),
  };
});

vi.mock("@/lib/firebase", () => ({
  db: {},
}));

// Mock formatCurrency to avoid locale issues in test
vi.mock("@/lib/utils", async () => {
  const actual = await vi.importActual("@/lib/utils");
  return {
    ...actual,
    formatCurrency: (val: number) => `R$ ${val.toFixed(2).replace(".", ",")}`,
  };
});

describe("TrackOrderContent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params.delete("id");
  });

  it("should render search input when no order is loaded", () => {
    (firestore.onSnapshot as any).mockImplementation(() => () => {});
    render(<TrackOrderContent />);
    expect(
      screen.getByPlaceholderText("Código do pedido")
    ).toBeTruthy();
    // Botão com texto visível, não só a lupa (#624/#611/#609).
    expect(
      screen.getByRole("button", { name: "Buscar pedido" }).textContent
    ).toContain("Buscar");
  });

  it("mostra a busca em andamento enquanto o pedido não chega", () => {
    localStorage.removeItem("lastOrderId");
    vi.mocked(firestore.onSnapshot).mockImplementation(() => () => {});
    render(<TrackOrderContent />);

    fireEvent.change(screen.getByLabelText("Código do pedido"), {
      target: { value: "order123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Buscar pedido" }));

    const button = screen.getByRole("button", { name: "Buscando pedido" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.textContent).toBe("Buscando…");
  });

  it("shows a fictitious WhatsApp example without filling or searching for it", () => {
    render(<TrackOrderContent />);

    const help = screen.getByRole("region", { name: "Onde encontro o código?" });
    expect(help.textContent).toContain("Exemplo fictício da mensagem");
    expect(help.textContent).toMatch(/Acompanhe seu pedido \(ID -\s+EXEMPLO123\):/);
    expect(help.textContent).toContain("Use o seu código, não o do exemplo.");
    expect((screen.getByRole("textbox", { name: "Código do pedido" }) as HTMLInputElement).value).toBe("");
    expect(firestore.onSnapshot).not.toHaveBeenCalled();
  });

  it("should auto-load order if ID is in URL", async () => {
    params.set("id", "order123");

    const mockOrder = {
      id: "order123",
      customerName: "Maria Silva",
      status: "pending",
      total: 150,
      items: [],
      deliveryMethod: "pickup",
    };

    (firestore.onSnapshot as any).mockImplementation(
      (_ref: any, callback: any) => {
        callback({
          exists: () => true,
          data: () => mockOrder,
          id: "order123",
        });
        return () => {};
      }
    );

    render(<TrackOrderContent />);

    await waitFor(() => {
      expect(screen.getByText(/Olá, Maria/)).toBeTruthy();
    });

    expect(screen.getByText(/Rastrear Pedido/)).toBeTruthy();
  });

  it("should show error if order not found", async () => {
    (firestore.onSnapshot as any).mockImplementation(
      (_ref: any, callback: any) => {
        callback({
          exists: () => false,
        });
        return () => {};
      }
    );

    render(<TrackOrderContent />);

    const input = screen.getByPlaceholderText("Código do pedido");
    fireEvent.change(input, { target: { value: "invalid-id" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText("Pedido não encontrado.")).toBeTruthy();
    });
  });

  it("should update URL when searching manually", async () => {
    const mockOrder = {
      id: "manual123",
      customerName: "João",
      status: "pending",
      total: 50,
      items: [],
      deliveryMethod: "delivery",
      address: "Rua A",
    };

    // Mock success response
    (firestore.onSnapshot as any).mockImplementation(
      (_ref: any, callback: any) => {
        callback({
          exists: () => true,
          data: () => mockOrder,
          id: "manual123",
        });
        return () => {};
      }
    );

    render(<TrackOrderContent />);

    const input = screen.getByPlaceholderText("Código do pedido");
    fireEvent.change(input, { target: { value: "manual123" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText(/Olá, João/)).toBeTruthy();
    });

    // Check if URL was updated
    // Note: The component logic checks if currentUrlId !== id. Initial URL param is empty.
    // So it should call router.replace
    expect(replaceMock).toHaveBeenCalled();
    expect(replaceMock.mock.calls[0][0]).toContain("id=manual123");
  });

  it("should show a distinct 'Pronto p/ Entrega' step (not 'Saiu p/ Entrega') when a delivery order is ready", async () => {
    const mockOrder = {
      id: "order-ready",
      customerName: "Ana",
      status: "ready",
      total: 80,
      items: [],
      deliveryMethod: "delivery",
      address: "Rua B",
    };

    (firestore.onSnapshot as any).mockImplementation(
      (_ref: any, callback: any) => {
        callback({
          exists: () => true,
          data: () => mockOrder,
          id: "order-ready",
        });
        return () => {};
      }
    );

    render(<TrackOrderContent />);

    const input = screen.getByPlaceholderText("Código do pedido");
    fireEvent.change(input, { target: { value: "order-ready" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText(/Olá, Ana/)).toBeTruthy();
    });

    // Both steps must be present and distinct for delivery orders
    expect(screen.getByText("Pronto p/ Entrega")).toBeTruthy();
    expect(screen.getByText("Saiu p/ Entrega")).toBeTruthy();
  });

  it("should keep the 4-step pickup timeline without a 'Saiu p/ Entrega' step", async () => {
    const mockOrder = {
      id: "order-pickup",
      customerName: "Bruno",
      status: "ready",
      total: 40,
      items: [],
      deliveryMethod: "pickup",
    };

    (firestore.onSnapshot as any).mockImplementation(
      (_ref: any, callback: any) => {
        callback({
          exists: () => true,
          data: () => mockOrder,
          id: "order-pickup",
        });
        return () => {};
      }
    );

    render(<TrackOrderContent />);

    const input = screen.getByPlaceholderText("Código do pedido");
    fireEvent.change(input, { target: { value: "order-pickup" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText(/Olá, Bruno/)).toBeTruthy();
    });

    expect(screen.getByText("Pronto")).toBeTruthy();
    expect(screen.queryByText("Saiu p/ Entrega")).toBeNull();
    expect(screen.queryByText("Pronto p/ Entrega")).toBeNull();
  });

  it("mostra o ponto de referência quando o pedido de entrega tem addressDetails.reference", async () => {
    const mockOrder = {
      id: "order-reference",
      customerName: "Carla",
      status: "pending",
      total: 60,
      items: [],
      deliveryMethod: "delivery",
      address: "Rua das Palmeiras, 45",
      addressDetails: {
        street: "Rua das Palmeiras",
        number: "45",
        reference: "Casa com portão verde",
      },
    };

    (firestore.onSnapshot as any).mockImplementation(
      (_ref: any, callback: any) => {
        callback({ exists: () => true, data: () => mockOrder, id: mockOrder.id });
        return () => {};
      }
    );

    render(<TrackOrderContent />);

    const input = screen.getByPlaceholderText("Código do pedido");
    fireEvent.change(input, { target: { value: mockOrder.id } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText(/Olá, Carla/)).toBeTruthy();
    });

    expect(screen.getByText(/Casa com portão verde/)).toBeTruthy();
  });

  it("mostra o troco pedido quando o pedido é pago em dinheiro e tem changeFor", async () => {
    const mockOrder = {
      id: "order-change",
      customerName: "Diego",
      status: "pending",
      total: 30,
      items: [],
      deliveryMethod: "pickup",
      paymentMethod: "cash",
      changeFor: "100",
    };

    (firestore.onSnapshot as any).mockImplementation(
      (_ref: any, callback: any) => {
        callback({ exists: () => true, data: () => mockOrder, id: mockOrder.id });
        return () => {};
      }
    );

    render(<TrackOrderContent />);

    const input = screen.getByPlaceholderText("Código do pedido");
    fireEvent.change(input, { target: { value: mockOrder.id } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText(/Olá, Diego/)).toBeTruthy();
    });

    expect(screen.getByText(/Troco para R\$ 100/)).toBeTruthy();
  });

  it("pedido legado sem addressDetails/changeFor não quebra e não mostra blocos vazios", async () => {
    const mockOrder = {
      id: "order-legacy",
      customerName: "Elaine",
      status: "pending",
      total: 45,
      items: [],
      deliveryMethod: "delivery",
      address: "Rua Antiga, 5",
      paymentMethod: "cash",
      // addressDetails e changeFor ausentes, como pedido gravado antes da #72.
    };

    (firestore.onSnapshot as any).mockImplementation(
      (_ref: any, callback: any) => {
        callback({ exists: () => true, data: () => mockOrder, id: mockOrder.id });
        return () => {};
      }
    );

    render(<TrackOrderContent />);

    const input = screen.getByPlaceholderText("Código do pedido");
    fireEvent.change(input, { target: { value: mockOrder.id } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText(/Olá, Elaine/)).toBeTruthy();
    });

    expect(screen.queryByText(/Ponto de referência/)).toBeNull();
    expect(screen.queryByText(/Troco para/)).toBeNull();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });
});
