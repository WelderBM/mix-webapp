// @vitest-environment happy-dom
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import { FloatingWhatsApp } from "./FloatingWhatsApp";

afterEach(cleanup);

describe("FloatingWhatsApp (#460)", () => {
  it("aparece na loja com a página de origem na mensagem", () => {
    pathname = "/produto/abc";
    render(<FloatingWhatsApp />);
    const link = screen.getByRole("link", { name: "Falar com a Mix no WhatsApp (abre em nova aba)" });
    expect(decodeURIComponent(link.getAttribute("href") ?? "")).toContain("/produto/abc");
  });

  it.each(["/admin/pedidos", "/meu-pedido", "/meu-pedido/abc"])("não aparece em %s", (path) => {
    pathname = path;
    render(<FloatingWhatsApp />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it.each(["/", "/fitas", "/baloes"])("em %s flutua só no desktop", (path) => {
    pathname = path;
    render(<FloatingWhatsApp />);
    const classes = screen.getByRole("link").className.split(/\s+/);
    expect(classes).toContain("lg:fixed");
    expect(classes).not.toContain("fixed");
    expect(classes).toContain("min-h-11");
    expect(screen.getByText("Falar com a Mix no WhatsApp")).toBeTruthy();
  });
});
