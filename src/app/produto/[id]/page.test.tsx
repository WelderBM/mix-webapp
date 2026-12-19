import { describe, expect, it, vi } from "vitest";
import { getDoc } from "firebase/firestore";
import { storefrontShareImage } from "@/lib/storefrontShareImage";
import { generateMetadata } from "./page";

vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
}));
vi.mock("@/components/features/ProductPageClient", () => ({
  default: () => null,
}));

describe("capa de compartilhamento de produto", () => {
  it("define a URL canônica relativa para um produto existente", async () => {
    vi.mocked(getDoc).mockResolvedValueOnce({
      id: "fita-azul",
      exists: () => true,
      data: () => ({ name: "Fita azul", price: 12 }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>);

    const metadata = await generateMetadata({ params: Promise.resolve({ id: "fita-azul" }) });

    expect(metadata.alternates?.canonical).toBe("/produto/fita-azul");
  });

  it("prioriza a foto de capa sobre a primeira imagem", async () => {
    vi.mocked(getDoc).mockResolvedValueOnce({
      id: "com-capa",
      exists: () => true,
      data: () => ({
        name: "Fita de teste",
        price: 12,
        images: [
          { url: "https://example.test/primeira.png" },
          { url: "https://example.test/capa.png", isCover: true },
        ],
      }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>);

    const metadata = await generateMetadata({ params: Promise.resolve({ id: "com-capa" }) });

    expect(metadata.openGraph?.images).toEqual(["https://example.test/capa.png"]);
  });

  it("usa a arte oficial quando não há nenhuma foto", async () => {
    vi.mocked(getDoc).mockResolvedValueOnce({
      id: "sem-foto",
      exists: () => true,
      data: () => ({ name: "Fita de teste", price: 12 }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>);

    const metadata = await generateMetadata({ params: Promise.resolve({ id: "sem-foto" }) });

    expect(metadata.openGraph?.images).toEqual([storefrontShareImage]);
  });
});
