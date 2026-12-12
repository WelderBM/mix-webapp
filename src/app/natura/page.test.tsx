// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import NaturaPage from "./page";

// Página é um Server Component async que busca produtos/settings no Firestore.
// Mockamos firebase/firestore pra resolver com dados vazios e testar só a
// renderização (hero sem banco de imagem + aviso/copy), sem tocar em rede real.
vi.mock("firebase/firestore", async () => {
  const actual = await vi.importActual<typeof import("firebase/firestore")>(
    "firebase/firestore"
  );
  return {
    ...actual,
    collection: vi.fn(),
    query: vi.fn(),
    orderBy: vi.fn(),
    doc: vi.fn(),
    getDocs: vi.fn().mockResolvedValue({ docs: [] }),
    getDoc: vi.fn().mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    }),
  };
});

describe("NaturaPage", () => {
  it("renders the hero heading without throwing", async () => {
    const jsx = await NaturaPage();
    render(jsx);
    expect(
      screen.getByRole("heading", { level: 1, name: /Natura em Boa Vista/i })
    ).toBeTruthy();
  });

  it("não promete linha completa/entrega rápida e exibe o aviso de marcas de terceiros", async () => {
    const jsx = await NaturaPage();
    const { container } = render(jsx);
    const text = container.textContent ?? "";
    expect(text).toMatch(/sem afiliação, patrocínio ou endosso oficial/i);
    expect(text).toMatch(/consulte a disponibilidade/i);
    expect(text).not.toMatch(/linha completa/i);
    expect(text).not.toMatch(/entrega rápida/i);
    expect(text).not.toMatch(/100% originais/i);
    expect(text).not.toMatch(/consultoria especializada/i);
  });

  it("não usa banco de imagem no hero nem bg-cover e mantém apenas foto real da loja", async () => {
    const jsx = await NaturaPage();
    const { container } = render(jsx);

    expect(container.innerHTML).not.toContain("bg-cover");
    expect(container.innerHTML).not.toContain("images.unsplash.com");
    expect(container.querySelector("section")?.querySelector("img")).toBeNull();

    const imgs = Array.from(container.querySelectorAll("img"));
    expect(imgs.length).toBeGreaterThan(0);
    // Hostname exato (não substring) p/ não disparar o CodeQL de sanitização.
    expect(
      imgs.every((img) => new URL(img.src).hostname !== "images.unsplash.com")
    ).toBe(true);
    expect(imgs[0]?.src).toContain("loja-fachada.webp");
  });
});
