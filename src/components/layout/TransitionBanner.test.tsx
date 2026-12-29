// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
const state = vi.hoisted(() => ({ settings: { whatsappNumber: "5595984244194", transitionBanner: undefined as unknown } }));
vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (sel: (s: typeof state) => unknown) => sel(state),
}));

import { TransitionBanner } from "./TransitionBanner";

beforeEach(() => {
  pathname = "/";
  sessionStorage.clear();
  state.settings.transitionBanner = { enabled: true };
});
afterEach(cleanup);

describe("TransitionBanner (#476)", () => {
  it("ligada: aparece com o texto padrão e o WhatsApp da página", async () => {
    pathname = "/fitas";
    render(<TransitionBanner />);
    expect(await screen.findByRole("region", { name: "Aviso da loja" })).toBeTruthy();
    expect(screen.getByText(/Nosso site ainda está crescendo/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Falar no WhatsApp (abre em nova aba)" });
    expect(decodeURIComponent(link.getAttribute("href") ?? "")).toContain("/fitas");
  });

  it("desligada, sem configuração ou com data vencida: não aparece", async () => {
    state.settings.transitionBanner = { enabled: false };
    render(<TransitionBanner />);
    await Promise.resolve();
    expect(screen.queryByRole("region")).toBeNull();
    cleanup();
    state.settings.transitionBanner = undefined;
    render(<TransitionBanner />);
    expect(screen.queryByRole("region")).toBeNull();
    cleanup();
    state.settings.transitionBanner = { enabled: true, until: "2020-01-01" };
    render(<TransitionBanner />);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("não aparece no admin", () => {
    pathname = "/admin/pedidos";
    render(<TransitionBanner />);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("fechada, não volta durante a visita", async () => {
    render(<TransitionBanner />);
    fireEvent.click(await screen.findByRole("button", { name: "Fechar aviso" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(sessionStorage.getItem("mix-transition-banner-closed")).toBe("1");
    cleanup();
    render(<TransitionBanner />);
    expect(screen.queryByRole("region")).toBeNull();
  });
});
