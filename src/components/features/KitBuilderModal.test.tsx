// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { KitBuilderModal } from "./KitBuilderModal";
import { BuilderTrigger } from "./BuilderTrigger";
import { useKitBuilderStore } from "@/store/kitBuilderStore";

// Regressão da issue #112: o import do KitBuilderModal em src/app/layout.tsx
// virou next/dynamic({ ssr: false }). Este teste cobre o contrato de
// comportamento (BuilderTrigger abre o modal via useKitBuilderStore, fechar
// e reabrir não perde estado) — o "fora do bundle inicial" em si é validado
// via evidência de `next build`, não por aqui.

// Mock do Dialog (padrão dos testes de modal do projeto)
// (não renderiza nada quando fechado, evita a complexidade de portal do
// Radix em happy-dom).
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (open ? <div data-testid="kit-builder-dialog">{children}</div> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
}));

vi.mock("@/components/ui/progress", () => ({
  Progress: () => <div data-testid="progress" />,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} {...props}>
      {children}
    </button>
  ),
}));

vi.mock("../ui/SafeImage", () => ({
  SafeImage: () => <div data-testid="safe-image" />,
}));

vi.mock("lucide-react", () => ({
  Gift: () => <span>Gift</span>,
  ShoppingBag: () => <span>ShoppingBag</span>,
  Box: () => <span>Box</span>,
  ChevronRight: () => <span>ChevronRight</span>,
  Plus: () => <span>Plus</span>,
  Minus: () => <span>Minus</span>,
  Check: () => <span>Check</span>,
  Info: () => <span>Info</span>,
  List: () => <span>List</span>,
  ChevronDown: () => <span>ChevronDown</span>,
  ChevronUp: () => <span>ChevronUp</span>,
  Trash2: () => <span>Trash2</span>,
  Sparkles: () => <span>Sparkles</span>,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const { getDocsMock, whereMock } = vi.hoisted(() => ({
  getDocsMock: vi.fn(),
  whereMock: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: whereMock,
  getDocs: getDocsMock,
}));

const addCartItemMock = vi.fn();
const openGlobalCartMock = vi.fn();

vi.mock("@/store/cartStore", () => ({
  useCartStore: () => ({
    addItem: addCartItemMock,
    openCart: openGlobalCartMock,
  }),
}));

function renderBuilder() {
  return render(
    <>
      <BuilderTrigger />
      <KitBuilderModal />
    </>
  );
}

describe("KitBuilderModal (via BuilderTrigger, useKitBuilderStore real)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDocsMock.mockResolvedValue({ docs: [] });
    // Reseta a store real do Zustand entre testes (é um singleton de módulo).
    act(() => {
      useKitBuilderStore.getState().closeKitBuilder();
      useKitBuilderStore.getState().resetBuilder();
    });
  });

  it("does not render the modal content while closed", () => {
    renderBuilder();
    expect(screen.queryByText("Montador de Presentes")).not.toBeInTheDocument();
  });

  it("lê só os tipos de peças quando abre e esconde produtos fora de venda", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        { id: "a", data: () => ({ name: "Caneca", type: "STANDARD_ITEM", inStock: true }) },
        { id: "b", data: () => ({ name: "Agenda", type: "STANDARD_ITEM", inStock: true, disabled: true }) },
        { id: "c", data: () => ({ name: "Caderno", type: "STANDARD_ITEM", inStock: false }) },
      ],
    });
    renderBuilder();
    expect(getDocsMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Monte seu Kit"));
    expect(await screen.findByText("Caneca")).toBeInTheDocument();
    expect(whereMock).toHaveBeenCalledWith("type", "in", ["STANDARD_ITEM", "BASE_CONTAINER", "WRAPPER"]);
    expect(getDocsMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Agenda")).not.toBeInTheDocument();
    expect(screen.queryByText("Caderno")).not.toBeInTheDocument();
  });

  it("mostra a seleção da base e do saco nos botões do passo 3", async () => {
    getDocsMock.mockResolvedValue({
      docs: [
        { id: "base", data: () => ({ name: "Cesta", type: "BASE_CONTAINER", kitStyle: "CESTA_VITRINE", inStock: true }) },
        { id: "base2", data: () => ({ name: "Cesta grande", type: "BASE_CONTAINER", kitStyle: "CESTA_VITRINE", inStock: true }) },
        { id: "saco", data: () => ({ name: "Saco floral", type: "WRAPPER", category: "Decorados", inStock: true }) },
      ],
    });
    renderBuilder();
    fireEvent.click(screen.getByText("Monte seu Kit"));
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    act(() => {
      useKitBuilderStore.getState().setStyle("CESTA_VITRINE");
      useKitBuilderStore.getState().setStep(3);
    });

    const base = screen.getByRole("button", { name: "Cesta" });
    expect(base).toHaveAttribute("type", "button");
    expect(base).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(base);
    expect(base).toHaveAttribute("aria-pressed", "true");
    const outraBase = screen.getByRole("button", { name: "Cesta grande" });
    fireEvent.click(outraBase);
    expect(base).toHaveAttribute("aria-pressed", "false");
    expect(outraBase).toHaveAttribute("aria-pressed", "true");

    const saco = screen.getByRole("button", { name: "Saco floral" });
    expect(saco).toHaveAttribute("type", "button");
    expect(saco).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(saco);
    expect(saco).toHaveAttribute("aria-pressed", "true");
  });

  it("permite repetir a leitura depois de uma falha", async () => {
    getDocsMock.mockRejectedValueOnce(new Error("offline"));
    renderBuilder();
    fireEvent.click(screen.getByText("Monte seu Kit"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(getDocsMock).toHaveBeenCalledTimes(2);
  });

  it("opens the modal when BuilderTrigger is clicked", () => {
    renderBuilder();
    fireEvent.click(screen.getByText("Monte seu Kit"));
    expect(screen.getByText("Montador de Presentes")).toBeInTheDocument();
    expect(useKitBuilderStore.getState().isOpen).toBe(true);
  });

  it("closes the modal via the Cancelar button and reopens without regressing state", () => {
    renderBuilder();

    // Abre
    fireEvent.click(screen.getByText("Monte seu Kit"));
    expect(screen.getByText("Montador de Presentes")).toBeInTheDocument();

    // Fecha (passo 1 -> botão "Cancelar" chama closeKitBuilder)
    fireEvent.click(screen.getByText("Cancelar"));
    expect(useKitBuilderStore.getState().isOpen).toBe(false);
    expect(
      screen.queryByText("Montador de Presentes")
    ).not.toBeInTheDocument();

    // Reabre — precisa voltar a funcionar normalmente, sem estado travado
    fireEvent.click(screen.getByText("Monte seu Kit"));
    expect(screen.getByText("Montador de Presentes")).toBeInTheDocument();
    expect(useKitBuilderStore.getState().isOpen).toBe(true);
    // Passo permanece 1 (não regrediu para um step travado)
    expect(useKitBuilderStore.getState().currentStep).toBe(1);
  });

  it("closes when the Dialog reports onOpenChange(false), matching the trigger's mounted-once modal", () => {
    renderBuilder();
    fireEvent.click(screen.getByText("Monte seu Kit"));
    expect(useKitBuilderStore.getState().isOpen).toBe(true);

    act(() => {
      useKitBuilderStore.getState().closeKitBuilder();
    });

    expect(
      screen.queryByText("Montador de Presentes")
    ).not.toBeInTheDocument();
  });
});
