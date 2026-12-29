// @vitest-environment happy-dom
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RibbonUsageCarousel } from "./RibbonUsageCarousel";

const { getDocMock, docMock } = vi.hoisted(() => ({ getDocMock: vi.fn(), docMock: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ doc: docMock, getDoc: getDocMock }));
vi.mock("@/components/ui/SafeImage", () => ({
  SafeImage: ({ alt, sizes, className }: { alt: string; sizes?: string; className?: string }) => (
    <span data-sizes={sizes} data-class={className}>{alt}</span>
  ),
}));

const photo = (id: string, description: string, finish: string) => ({
  id, description, finish, colors: [], url: `https://firebasestorage.googleapis.com/v0/b/dummy/o/${id}`,
});

async function renderPhotos(count: number) {
  const photos = Array.from({ length: count }, (_, index) =>
    photo(String(index), `Laço ${index + 1}`, "Lisa"),
  );
  getDocMock.mockResolvedValue({ data: () => ({ photos }) });
  render(<RibbonUsageCarousel page="home" />);

  const labels = await Promise.all(
    photos.map(({ description }) => screen.findByText(description)),
  );
  return { labels, list: screen.getByRole("list", { name: "Ideias com fitas" }) };
}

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

  it.each([1, 2])("com %i foto(s), não renderiza as setas", async (count) => {
    await renderPhotos(count);
    expect(screen.queryByLabelText("Foto anterior")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Próxima foto")).not.toBeInTheDocument();
  });

  it.each([
    { count: 3, hidden: "sm:hidden" },
    { count: 4, hidden: "lg:hidden" },
    { count: 5, hidden: null },
  ])("com $count fotos, exibe as setas nos tamanhos previstos", async ({ count, hidden }) => {
    await renderPhotos(count);
    const controls = screen.getByRole("button", { name: "Foto anterior" }).parentElement;
    expect(screen.getByRole("button", { name: "Próxima foto" }).parentElement).toBe(controls);
    expect(controls).toHaveClass("flex");
    expect(controls).not.toHaveClass("hidden");
    if (hidden) expect(controls).toHaveClass(hidden);
    if (hidden !== "sm:hidden") expect(controls).not.toHaveClass("sm:hidden");
    if (hidden !== "lg:hidden") expect(controls).not.toHaveClass("lg:hidden");
  });

  it.each([
    {
      count: 1,
      alignment: "justify-center",
      absentAlignments: ["sm:justify-center", "lg:justify-center"],
      itemClasses: ["w-full", "max-w-[18rem]"],
      sizes: "(max-width: 319px) calc(100vw - 32px), 288px",
    },
    {
      count: 2,
      alignment: "justify-center",
      absentAlignments: ["sm:justify-center", "lg:justify-center"],
      itemClasses: ["w-[44%]", "sm:w-[calc((100%-0.75rem)/2)]", "sm:max-w-[16rem]"],
      sizes: "(max-width: 639px) calc(44vw - 14px), 256px",
    },
    {
      count: 3,
      alignment: "sm:justify-center",
      absentAlignments: ["justify-center", "lg:justify-center"],
      itemClasses: ["w-[44%]", "sm:w-[calc((100%-1.5rem)/3)]", "sm:max-w-[15rem]"],
      sizes: "(max-width: 639px) calc(44vw - 14px), (max-width: 775px) calc(33.34vw - 18.67px), 240px",
    },
    {
      count: 4,
      alignment: "lg:justify-center",
      absentAlignments: ["justify-center", "sm:justify-center"],
      itemClasses: [
        "w-[44%]",
        "sm:w-[calc((100%-1.5rem)/3)]",
        "lg:w-[calc((100%-2.25rem)/4)]",
        "lg:max-w-[15rem]",
      ],
      sizes: "(max-width: 639px) calc(44vw - 14px), (max-width: 1023px) calc(33.34vw - 18.67px), 240px",
    },
    {
      count: 5,
      alignment: null,
      absentAlignments: ["justify-center", "sm:justify-center", "lg:justify-center"],
      itemClasses: [
        "w-[44%]",
        "sm:w-[calc((100%-1.5rem)/3)]",
        "lg:w-[calc((100%-2.25rem)/4)]",
        "xl:w-[calc((100%-3rem)/5)]",
      ],
      sizes: "(max-width: 639px) calc(44vw - 14px), (max-width: 1023px) calc(33.34vw - 18.67px), (max-width: 1151px) calc(25vw - 17px), (max-width: 1279px) 271px, 216px",
    },
  ])("com $count foto(s), aplica o layout e sizes correspondentes", async ({
    count,
    alignment,
    absentAlignments,
    itemClasses,
    sizes,
  }) => {
    const { labels, list } = await renderPhotos(count);

    expect(list).toHaveClass("flex", "snap-x", "snap-mandatory", "gap-3", "overflow-x-auto");
    if (alignment) expect(list).toHaveClass(alignment);
    for (const absentAlignment of absentAlignments) {
      expect(list).not.toHaveClass(absentAlignment);
    }

    for (const label of labels) {
      const item = label.closest("li");
      const frame = label.parentElement;

      expect(item).toHaveClass(...itemClasses, "shrink-0", "snap-start");
      expect(frame).toHaveClass(
        "aspect-[16/10]",
        "bg-slate-100",
        "ring-1",
        "ring-inset",
        "ring-slate-200/70",
      );
      expect(frame).not.toHaveClass("aspect-square");
      expect(label).toHaveAttribute("data-sizes", sizes);
      expect(label).toHaveAttribute("data-class", "object-contain");
      expect(label.getAttribute("data-class")).not.toContain("object-cover");
    }
  });
});
