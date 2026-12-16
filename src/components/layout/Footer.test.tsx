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
