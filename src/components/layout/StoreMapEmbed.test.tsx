// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
  storeMapsEmbedUrl,
} from "@/lib/storeAddress";
import { DEFAULT_STORE_MAP_TITLE, StoreMapEmbed } from "./StoreMapEmbed";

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

  it("renderiza fallback com endereço da loja e link externo para o mapa", () => {
    render(<StoreMapEmbed />);

    expect(screen.getByText(STORE_ADDRESS_LINE)).toBeTruthy();

    const link = screen.getByRole("link", { name: /Abrir no mapa/i });
    expect(link.getAttribute("href")).toBe(STORE_MAPS_URL);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("permite parametrizar zoom, allowFullScreen, classes e overlay", () => {
    const { container } = render(
      <StoreMapEmbed
        zoom={16}
        allowFullScreen
        className="h-96"
        iframeClassName="grayscale hover:grayscale-0"
        overlay={<span data-testid="map-badge">Mix Novidades</span>}
      />
    );

    const iframe = container.querySelector("iframe");
    expect(iframe?.getAttribute("src")).toBe(storeMapsEmbedUrl(16));
    expect(iframe?.hasAttribute("allowfullscreen")).toBe(true);
    expect(iframe?.className).toContain("grayscale");
    expect(container.firstElementChild?.className).toContain("h-96");
    expect(screen.getByTestId("map-badge").textContent).toBe("Mix Novidades");
  });
});
