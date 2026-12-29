// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { fetchChosenImage, searchImages } from "@/lib/imageSearch/client";
import type { ImageResult } from "@/lib/imageSearch/provider";
import { ImageSearchDialog } from "./ImageSearchDialog";

vi.mock("@/lib/imageSearch/client", () => ({
  searchImages: vi.fn(),
  fetchChosenImage: vi.fn(),
}));

it("mostra o andamento da busca e do download da foto escolhida", async () => {
  const search = Promise.withResolvers<ImageResult[]>();
  const download = Promise.withResolvers<Blob>();
  vi.mocked(searchImages).mockReturnValueOnce(search.promise);
  vi.mocked(fetchChosenImage).mockReturnValueOnce(download.promise);
  const onPick = vi.fn();
  const result = {
    title: "Balão vermelho",
    imageUrl: "https://example.test/foto.jpg",
    thumbnailUrl: "https://example.test/miniatura.jpg",
    width: null,
    height: null,
    domain: "example.test",
  };

  render(
    <ImageSearchDialog open initialQuery="Balão" onOpenChange={vi.fn()} onPick={onPick} />,
  );

  const buscar = screen.getByRole("button", { name: "Buscar" });
  expect(buscar.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  fireEvent.click(buscar);
  await waitFor(() => expect(searchImages).toHaveBeenCalledWith("Balão"));
  expect(buscar).toHaveAccessibleName("Buscando…");
  expect(buscar.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

  search.resolve([result]);
  fireEvent.click(await screen.findByRole("button", { name: "Ver foto: Balão vermelho" }));
  const usar = screen.getByRole("button", { name: "Usar esta foto" });
  fireEvent.click(usar);
  await waitFor(() => expect(fetchChosenImage).toHaveBeenCalledWith(result.imageUrl));
  expect(usar).toHaveAccessibleName("Baixando foto…");
  expect(usar.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

  const photo = new Blob();
  download.resolve(photo);
  await waitFor(() => expect(onPick).toHaveBeenCalledWith(photo));
});
