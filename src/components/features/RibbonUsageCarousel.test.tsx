// @vitest-environment happy-dom
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RibbonUsageCarousel } from "./RibbonUsageCarousel";

const { getDocMock, docMock } = vi.hoisted(() => ({ getDocMock: vi.fn(), docMock: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ doc: docMock, getDoc: getDocMock }));
vi.mock("@/components/ui/SafeImage", () => ({
  SafeImage: ({ alt }: { alt: string }) => <span>{alt}</span>,
}));

const photo = (id: string, description: string, finish: string) => ({
  id, description, finish, colors: [], url: `https://firebasestorage.googleapis.com/v0/b/dummy/o/${id}`,
});

describe("RibbonUsageCarousel", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sem galeria, não renderiza seção vazia", async () => {
    getDocMock.mockResolvedValue({ data: () => undefined });
    render(<RibbonUsageCarousel page="home" />);
    await waitFor(() => expect(getDocMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("mostra as fotos do acabamento ativo em /fitas sem reler o documento", async () => {
    getDocMock.mockResolvedValue({
      data: () => ({ photos: [photo("a", "Laço liso", "Lisa"), photo("b", "Laço decorado", "Decorada")] }),
    });
    const { rerender } = render(<RibbonUsageCarousel page="fitas" finish="Lisa" filterByFinish />);
    expect(await screen.findByText("Laço liso")).toBeInTheDocument();
    expect(screen.queryByText("Laço decorado")).not.toBeInTheDocument();
    rerender(<RibbonUsageCarousel page="fitas" finish="Decorada" filterByFinish />);
    expect(screen.getByText("Laço decorado")).toBeInTheDocument();
    expect(screen.queryByText("Laço liso")).not.toBeInTheDocument();
    expect(getDocMock).toHaveBeenCalledTimes(1);
    expect(docMock).toHaveBeenCalledWith({}, "settings", "ribbonUsagePhotos");
  });
});
