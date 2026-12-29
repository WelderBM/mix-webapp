// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ImageUploadModal } from "./ImageUploadModal";

vi.mock("./ImageUpload", () => ({ ImageUpload: () => null }));
vi.mock("./PhotoSearchSuggestions", () => ({ PhotoSearchSuggestions: () => null }));
vi.mock("@/components/ui/SafeImage", () => ({
  SafeImage: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

afterEach(cleanup);

describe("ImageUploadModal", () => {
  it("identifica o item nas ações e na miniatura", () => {
    render(<ImageUploadModal value="/foto.jpg" onChange={vi.fn()} searchHint="balão Metalizado" />);

    expect(screen.getByRole("button", { name: /trocar imagem de balão metalizado/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /remover imagem de balão metalizado/i })).toBeTruthy();
    expect(screen.getByAltText(/imagem atual de balão metalizado/i)).toBeTruthy();
  });

  it("nomeia a escolha sem imagem nem sugestão", () => {
    render(<ImageUploadModal />);

    expect(screen.getByRole("button", { name: /^escolher imagem$/i })).toBeTruthy();
  });

  it("identifica o item no envio múltiplo", () => {
    render(<ImageUploadModal multiple searchHint="balão Metalizado" />);

    expect(screen.getByRole("button", { name: /clique para subir arquivos de balão metalizado/i })).toBeTruthy();
  });
});
