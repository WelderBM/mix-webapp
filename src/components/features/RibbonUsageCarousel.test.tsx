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

  it("com 3+ fotos, usa densidade compacta e proporção 4/3", async () => {
    getDocMock.mockResolvedValue({
      data: () => ({
        photos: [
          photo("a", "Laço cetim", "Lisa"),
          photo("b", "Laço estampado", "Decorada"),
          photo("c", "Laço duplo", "Lisa"),
        ],
      }),
    });
    render(<RibbonUsageCarousel page="home" />);

    const first = await screen.findByText("Laço cetim");
    const labels = [first, screen.getByText("Laço estampado"), screen.getByText("Laço duplo")];

    for (const label of labels) {
      const item = label.closest("li");
      expect(item).toHaveClass(
        "w-[44%]",
        "sm:w-[calc((100%-1.5rem)/3)]",
        "lg:w-[calc((100%-2.25rem)/4)]",
        "xl:w-[calc((100%-3rem)/5)]",
      );
      expect(label.parentElement).toHaveClass("aspect-[4/3]");
      expect(label.parentElement).not.toHaveClass("aspect-square");
    }
  });
});
