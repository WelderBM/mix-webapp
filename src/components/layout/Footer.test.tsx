// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
  storeMapsEmbedUrl,
} from "@/lib/storeAddress";
import { DEFAULT_STORE_MAP_TITLE } from "./StoreMapEmbed";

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
  it("usa StoreMapEmbed com zoom 16, selo Mix Novidades, fallback e links apontando para STORE_MAPS_URL", () => {
    const { container } = render(<Footer />);

    const iframe = container.querySelector("iframe");
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("title")).toBe(DEFAULT_STORE_MAP_TITLE);
    expect(iframe?.getAttribute("src")).toBe(storeMapsEmbedUrl(16));
    expect(iframe?.hasAttribute("allowfullscreen")).toBe(true);

    expect(screen.getByText("Mix Novidades")).toBeTruthy();
    expect(screen.getByText(STORE_ADDRESS_LINE)).toBeTruthy();

    const fallbackLink = screen.getByRole("link", { name: /Abrir no mapa/i });
    expect(fallbackLink.getAttribute("href")).toBe(STORE_MAPS_URL);
    expect(fallbackLink.getAttribute("target")).toBe("_blank");
    expect(fallbackLink.getAttribute("rel")).toBe("noopener noreferrer");

    const directionsLink = screen.getByRole("link", { name: /Como chegar/i });
    expect(directionsLink.getAttribute("href")).toBe(STORE_MAPS_URL);
    expect(directionsLink.getAttribute("target")).toBe("_blank");
    expect(directionsLink.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
