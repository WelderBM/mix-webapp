// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
  storeMapsEmbedUrl,
} from "@/lib/storeAddress";
import {
  DEFAULT_STORE_MAP_TITLE,
  STORE_MAP_SHORT_ADDRESS,
  StoreMapEmbed,
} from "./StoreMapEmbed";

afterEach(cleanup);

describe("StoreMapEmbed (#731)", () => {
  it("renderiza iframe com title, src, loading e referrerPolicy padrão", () => {
    const { container } = render(<StoreMapEmbed />);
    const iframe = container.querySelector("iframe");

    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("title")).toBe(DEFAULT_STORE_MAP_TITLE);
    expect(iframe?.getAttribute("src")).toBe(storeMapsEmbedUrl(15));
    expect(iframe?.getAttribute("loading")).toBe("lazy");
    expect(iframe?.getAttribute("referrerpolicy")).toBe(
      "no-referrer-when-downgrade"
    );
    expect(iframe?.hasAttribute("allowfullscreen")).toBe(false);
  });

  it("renderiza faixa visível acima do iframe com endereço curto e link externo único", () => {
    const { container } = render(<StoreMapEmbed />);

    expect(screen.getByText(STORE_MAP_SHORT_ADDRESS)).toBeTruthy();

    const links = screen.getAllByRole("link", { name: /Abrir no mapa/i });
    expect(links).toHaveLength(1);

    const link = links[0];
    expect(link.getAttribute("href")).toBe(STORE_MAPS_URL);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");

    const bar = container.querySelector('[data-map-layer="bar"]');
    expect(bar).not.toBeNull();
    expect(bar?.contains(link)).toBe(true);
    expect(bar?.getAttribute("aria-hidden")).toBeNull();
  });

  it("garante alvo de toque mínimo de 44px (min-h-11) no link Abrir no mapa e endereço legível sem truncate (#734, #738)", () => {
    const { container } = render(<StoreMapEmbed />);

    const link = screen.getByRole("link", {
      name: "Abrir no mapa (abre em nova aba)",
    });
    const linkClasses = link.className.split(/\s+/);

    expect(linkClasses).toContain("min-h-11");
    expect(linkClasses).not.toContain("min-h-9");
    expect(linkClasses).toContain("shrink-0");
    expect(linkClasses).toContain("whitespace-nowrap");

    const address = screen.getByText(STORE_MAP_SHORT_ADDRESS);
    const addressClasses = address.className.split(/\s+/);
    expect(addressClasses).toContain("min-w-0");
    expect(addressClasses).not.toContain("truncate");
    expect(addressClasses).toContain("leading-snug");
    expect(addressClasses).toContain("break-words");
    expect(address.getAttribute("title")).toBe(STORE_ADDRESS_LINE);

    const fallback = container.querySelector('[data-map-layer="fallback"]');
    expect(fallback?.className.split(/\s+/)).toContain("pb-24");
  });

  it("fixa a ordem das camadas (fallback z-0 atrás, iframe z-10 no meio, faixa z-20 acima) sem foco encoberto e sem duplicação em leitor de tela", () => {
    const { container } = render(<StoreMapEmbed />);
    const root = container.firstElementChild;
    const fallback = container.querySelector('[data-map-layer="fallback"]');
    const iframe = container.querySelector("iframe");
    const bar = container.querySelector('[data-map-layer="bar"]');

    expect(root?.className).toContain("relative");
    expect(fallback).not.toBeNull();
    expect(iframe).not.toBeNull();
    expect(bar).not.toBeNull();

    // Hierarquia de z-index garante chip acima do iframe (mesmo se o iframe for opaco)
    expect(fallback?.className).toContain("z-0");
    expect(iframe?.className).toContain("z-10");
    expect(bar?.className).toContain("z-20");

    // Ordem no DOM: fallback -> iframe -> faixa/chip visível
    expect(
      fallback!.compareDocumentPosition(iframe!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      iframe!.compareDocumentPosition(bar!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // Fallback atrás do iframe é puramente decorativo (aria-hidden) e sem focáveis (WCAG 2.4.11)
    expect(fallback?.getAttribute("aria-hidden")).toBe("true");
    expect(fallback?.textContent).toContain(STORE_ADDRESS_LINE);
    expect(
      fallback?.querySelector("a, button, input, select, textarea, [tabindex]")
    ).toBeNull();

    // Faixa visível permite clique no chip/link sem bloquear cliques fora dele
    expect(bar?.className).toContain("pointer-events-none");
    const chip = bar?.firstElementChild;
    expect(chip?.className).toContain("pointer-events-auto");
    const link = screen.getByRole("link", {
      name: "Abrir no mapa (abre em nova aba)",
    });
    expect(chip?.contains(link)).toBe(true);
  });

  it("permite parametrizar zoom, allowFullScreen, classes e overlay convivendo com a faixa inferior", () => {
    const { container } = render(
      <StoreMapEmbed
        zoom={16}
        allowFullScreen
        className="h-96"
        iframeClassName="grayscale hover:grayscale-0"
        overlay={
          <span
            data-testid="map-badge"
            className="absolute top-3 left-3 z-20"
          >
            Mix Novidades
          </span>
        }
      />
    );

    const iframe = container.querySelector("iframe");
    const badge = screen.getByTestId("map-badge");
    const bar = container.querySelector('[data-map-layer="bar"]');

    expect(iframe?.getAttribute("src")).toBe(storeMapsEmbedUrl(16));
    expect(iframe?.hasAttribute("allowfullscreen")).toBe(true);
    expect(iframe?.className).toContain("grayscale");
    expect(container.firstElementChild?.className).toContain("h-96");
    expect(badge.textContent).toBe("Mix Novidades");
    expect(badge.className).toContain("top-3");
    expect(bar?.className).toContain("bottom-2.5");
  });
});
