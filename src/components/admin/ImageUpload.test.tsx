// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ImageUpload } from "./ImageUpload";

const { uploadBytes } = vi.hoisted(() => ({ uploadBytes: vi.fn() }));

vi.mock("firebase/storage", () => ({
  uploadBytes,
  ref: vi.fn(() => ({})),
  getDownloadURL: vi.fn().mockResolvedValue("https://exemplo/nova.jpg"),
}));
vi.mock("@/lib/firebase", () => ({ storage: {} }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/SafeImage", () => ({ SafeImage: () => null }));

afterEach(cleanup);

it("expõe o botão de remoção e anuncia o envio enquanto a foto de capa é enviada", async () => {
  const upload = Promise.withResolvers<{ ref: object }>();
  uploadBytes.mockReturnValueOnce(upload.promise);
  const onChange = vi.fn();
  const { container } = render(
    <ImageUpload value="https://exemplo/foto.jpg" onChange={onChange} />
  );

  const remove = screen.getByRole("button", { name: "Remover foto de capa" });
  expect(remove.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");

  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [new File(["foto"], "nova.jpg", { type: "image/jpeg" })] },
  });

  const status = screen.getByRole("status");
  expect(status.textContent).toContain("Enviando…");
  expect(status.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");

  upload.resolve({ ref: {} });
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(onChange).toHaveBeenCalledWith("https://exemplo/nova.jpg");
});
