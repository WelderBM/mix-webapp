// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  STORE_MAPS_URL,
  storeMapsEmbedUrl,
} from "@/lib/storeAddress";
import {
  DEFAULT_STORE_MAP_TITLE,
  STORE_MAP_SHORT_ADDRESS,
} from "./StoreMapEmbed";
import { STORE_CNPJ, STORE_LEGAL_NAME } from "@/lib/storeIdentity";

const splitClasses = (value: string | null | undefined) =>
  (value ?? "").trim().split(/\s+/).filter(Boolean);

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

vi.mock("next/image", () => ({
  default: ({ alt, src }: { alt: string; src: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} />
  ),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (
    selector: (state: {
      settings: { storeName: string; whatsappNumber: string };
    }) => unknown
  ) =>
    selector({
      settings: {
        storeName: "Mix Novidades",
        whatsappNumber: "5595984244194",
      },
    }),
}));

import { Footer } from "./Footer";

afterEach(cleanup);

describe("Footer — mapa e fallback (#731)", () => {
  it("usa StoreMapEmbed com zoom 16, selo Mix Novidades no topo, faixa visível z-20 embaixo e links para STORE_MAPS_URL", () => {
    const { container } = render(<Footer />);

    const iframe = container.querySelector("iframe");
    const fallback = container.querySelector('[data-map-layer="fallback"]');
    const bar = container.querySelector('[data-map-layer="bar"]');

    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("title")).toBe(DEFAULT_STORE_MAP_TITLE);
    expect(iframe?.getAttribute("src")).toBe(storeMapsEmbedUrl(16));
    expect(iframe?.hasAttribute("allowfullscreen")).toBe(true);

    const badge = screen.getByText("Mix Novidades");
    expect(badge.parentElement?.className).toContain("top-3");
    expect(badge.parentElement?.className).toContain("z-20");

    expect(bar?.className).toContain("bottom-2.5");
    expect(bar?.className).toContain("z-20");
    expect(screen.getByText(STORE_MAP_SHORT_ADDRESS)).toBeTruthy();

    expect(fallback?.getAttribute("aria-hidden")).toBe("true");
    expect(fallback?.querySelector("a, button, [tabindex]")).toBeNull();

    const openMapLink = screen.getByRole("link", { name: /Abrir no mapa/i });
    expect(bar?.contains(openMapLink)).toBe(true);
    expect(openMapLink.getAttribute("href")).toBe(STORE_MAPS_URL);
    expect(openMapLink.getAttribute("target")).toBe("_blank");
    expect(openMapLink.getAttribute("rel")).toBe("noopener noreferrer");

    const directionsLink = screen.getByRole("link", { name: /Como chegar/i });
    expect(directionsLink.getAttribute("href")).toBe(STORE_MAPS_URL);
    expect(directionsLink.getAttribute("target")).toBe("_blank");
    expect(directionsLink.getAttribute("rel")).toBe("noopener noreferrer");
  });
});

describe("Footer — linha final com CNPJ e cadeado (#752)", () => {
  it("permite wrap entre blocos com respiro lateral, CNPJ sem quebra interna e cadeado 44px", () => {
    render(<Footer />);

    const adminLink = screen.getByRole("link", {
      name: "Acesso Administrativo",
    });
    const bottomLine = adminLink.closest("p");
    expect(bottomLine).not.toBeNull();

    const bottomLineClasses = splitClasses(bottomLine?.className);
    expect(bottomLineClasses).toContain("flex");
    expect(bottomLineClasses).toContain("flex-wrap");
    expect(bottomLineClasses).toContain("justify-center");
    expect(bottomLineClasses).toContain("items-center");
    expect(bottomLineClasses).toContain("text-[#6B0F1A]");
    expect(bottomLineClasses).not.toContain("flex-nowrap");
    expect(bottomLineClasses).not.toContain("whitespace-nowrap");

    const bottomContainer = bottomLine?.parentElement;
    expect(bottomContainer).not.toBeNull();
    expect(splitClasses(bottomContainer?.className)).toContain("px-4");

    expect(bottomLine?.textContent).toContain("Todos os direitos reservados.");
    expect(bottomLine?.textContent).toContain(STORE_LEGAL_NAME);
    expect(bottomLine?.textContent).toContain(STORE_CNPJ);

    const escapedCnpj = STORE_CNPJ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const cnpjElement = screen.getByText(new RegExp(escapedCnpj));
    expect(bottomLine?.contains(cnpjElement)).toBe(true);
    expect(cnpjElement).not.toBe(bottomLine);
    expect(splitClasses(cnpjElement.className)).toContain("whitespace-nowrap");

    expect(adminLink.getAttribute("href")).toBe("/admin");
    expect(adminLink.getAttribute("aria-label")).toBe("Acesso Administrativo");
    const adminClasses = splitClasses(adminLink.className);
    expect(adminClasses).toContain("min-h-11");
    expect(adminClasses).toContain("min-w-11");
    expect(adminClasses).toContain("shrink-0");
  });

  it("não inicia o bloco da razão social com espaço residual (#754)", () => {
    render(<Footer />);

    const adminLink = screen.getByRole("link", {
      name: "Acesso Administrativo",
    });
    const bottomLine = adminLink.closest("p");
    expect(bottomLine).not.toBeNull();

    const escapedCnpj = STORE_CNPJ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const cnpjElement = screen.getByText(new RegExp(escapedCnpj));
    const legalBlock = cnpjElement.parentElement;

    expect(legalBlock).not.toBeNull();
    expect(legalBlock?.tagName).toBe("SPAN");
    expect(legalBlock?.parentElement).toBe(bottomLine);
    expect(legalBlock?.textContent).toBe(
      `${STORE_LEGAL_NAME} — CNPJ: ${STORE_CNPJ}.`
    );
  });
});

describe("Footer — acessibilidade (#910)", () => {
  it("avisa no nome dos links de contato e rota que abrem em nova aba", () => {
    render(<Footer />);

    for (const name of [
      /CEP .*\(abre em nova aba\)/,
      /98424-4194 \(abre em nova aba\)/,
      /Como chegar \(abre em nova aba\)/,
    ]) {
      expect(screen.getByRole("link", { name }).getAttribute("target")).toBe("_blank");
    }
  });

  it("oculta os ícones decorativos dos leitores de tela", () => {
    const { container } = render(<Footer />);
    const icons = container.querySelectorAll("footer svg");

    expect(icons.length).toBeGreaterThan(0);
    icons.forEach((icon) => {
      expect(icon.getAttribute("aria-hidden")).toBe("true");
    });
  });
});
