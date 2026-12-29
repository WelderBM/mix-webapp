// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PhotoSearchSuggestions } from "./PhotoSearchSuggestions";

vi.mock("@/components/admin/ImageSearchDialog", () => ({
  ImageSearchDialog: ({ open, onPick }: { open: boolean; onPick: (photo: Blob) => void }) =>
    open ? (
      <button onClick={() => onPick(new Blob(["foto"], { type: "image/jpeg" }))}>
        Escolher foto
      </button>
    ) : null,
}));

vi.mock("@/lib/imageSearch/client", () => ({
  imageSearchEnabled: vi.fn().mockResolvedValue(true),
}));

const uploadBytes = vi.hoisted(() => vi.fn());
vi.mock("firebase/storage", () => ({
  ref: vi.fn(),
  uploadBytes,
  getDownloadURL: vi.fn().mockResolvedValue("https://example.com/foto.jpg"),
}));

describe("PhotoSearchSuggestions", () => {
  it("anuncia o envio e desabilita a sugestão enquanto a foto é enviada", async () => {
    let liberar!: () => void;
    const gate = new Promise<void>((resolve) => { liberar = resolve; });
    uploadBytes.mockImplementationOnce(async () => {
      await gate;
      return { ref: {} };
    });

    render(<PhotoSearchSuggestions hint="Balão" folder="produtos" onUploaded={vi.fn()} />);
    const sugestao = screen.getByRole("button", { name: "Balão" });
    await waitFor(() => expect(sugestao).toBeEnabled());
    expect(sugestao).toHaveAttribute("aria-busy", "false");

    try {
      fireEvent.click(sugestao);
      fireEvent.click(screen.getByRole("button", { name: "Escolher foto" }));
      await waitFor(() => expect(uploadBytes).toHaveBeenCalledOnce());
      expect(sugestao).toHaveAttribute("aria-busy", "true");
      expect(sugestao).toBeDisabled();
      expect(screen.getByRole("status")).toHaveTextContent("Enviando foto…");
    } finally {
      liberar();
    }

    await waitFor(() => expect(sugestao).toBeEnabled());
    expect(sugestao).toHaveAttribute("aria-busy", "false");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
