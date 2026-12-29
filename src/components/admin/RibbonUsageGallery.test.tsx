// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RibbonUsageGallery } from "./RibbonUsageGallery";

const { subscribe, runTransaction, upload, getDownloadURL, set, get } = vi.hoisted(() => ({
  subscribe: vi.fn(),
  runTransaction: vi.fn(),
  upload: vi.fn(),
  getDownloadURL: vi.fn(),
  set: vi.fn(),
  get: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ db: {}, storage: {} }));
vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db, collection, name) => `${collection}/${name}`),
  onSnapshot: subscribe,
  runTransaction,
}));
vi.mock("firebase/storage", () => ({ ref: vi.fn(), uploadBytes: upload, getDownloadURL }));
vi.mock("@/components/ui/SafeImage", () => ({ SafeImage: () => null }));

const photo = { id: "a", url: "https://firebasestorage.googleapis.com/v0/b/dummy/o/a",
  description: "Laço para presente", finish: "Lisa", colors: ["Rosa"] };

describe("RibbonUsageGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    subscribe.mockImplementation((_ref, next) => {
      next({ data: () => ({ photos: [photo] }) });
      return () => {};
    });
    get.mockResolvedValue({ data: () => ({ photos: [photo] }) });
    runTransaction.mockImplementation((_db, update) => update({ get, set }));
    upload.mockResolvedValue({ ref: {} });
    getDownloadURL.mockResolvedValue("https://firebasestorage.googleapis.com/v0/b/dummy/o/new");
  });

  it("abre a galeria sob demanda e remove só a foto escolhida", async () => {
    const other = { ...photo, id: "b", description: "Presente com fita" };
    get.mockResolvedValue({ data: () => ({ photos: [photo, other] }) });
    render(<RibbonUsageGallery />);
    expect(subscribe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Fotos de uso" }));
    fireEvent.click(screen.getByRole("button", { name: "Remover foto: Laço para presente" }));
    await waitFor(() => expect(set).toHaveBeenCalledWith("settings/ribbonUsagePhotos", { photos: [other] }));
  });

  it("anuncia o salvamento e desabilita remover e publicar durante a remoção", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    runTransaction.mockReturnValueOnce(gate);

    render(<RibbonUsageGallery />);
    fireEvent.click(screen.getByRole("button", { name: "Fotos de uso" }));
    const remove = screen.getByRole("button", { name: "Remover foto: Laço para presente" });
    const publish = screen.getByRole("button", { name: "Publicar foto" });
    const expectIdle = () => {
      expect(remove.getAttribute("aria-busy")).toBe("false");
      expect(publish.getAttribute("aria-busy")).toBe("false");
      expect(screen.queryByRole("status")).toBeNull();
    };

    try {
      expectIdle();
      fireEvent.click(remove);
      for (const button of [remove, publish]) {
        expect(button.getAttribute("aria-busy")).toBe("true");
        expect(button.hasAttribute("disabled")).toBe(true);
      }
      expect(screen.getByRole("status").textContent).toBe("Salvando…");
    } finally {
      release();
    }
    await waitFor(expectIdle);
  });

  it("publica foto com descrição e marcas sem sobrescrever a galeria", async () => {
    render(<RibbonUsageGallery />);
    fireEvent.click(screen.getByRole("button", { name: "Fotos de uso" }));
    const fileInput = screen.getByLabelText("Foto de uso da Mix");
    fireEvent.change(fileInput, { target: { files: [new File(["imagem"], "laco.png", { type: "image/png" })] } });
    fireEvent.change(screen.getByLabelText("Descrição da foto"), { target: { value: "Fita lilás no presente" } });
    fireEvent.change(screen.getByLabelText("Acabamento"), { target: { value: "Decorada" } });
    fireEvent.change(screen.getByLabelText("Cores separadas por vírgulas"), { target: { value: "Lilás, Rosa, Lilás" } });
    fireEvent.submit(fileInput.closest("form")!);

    await waitFor(() => expect(set).toHaveBeenCalledWith("settings/ribbonUsagePhotos", {
      photos: [photo, expect.objectContaining({
        description: "Fita lilás no presente", finish: "Decorada", colors: ["Lilás", "Rosa"],
      })],
    }));
  });
});
