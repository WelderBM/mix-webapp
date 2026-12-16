import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { storefrontShareImage } from "./storefrontShareImage";

type CapturedFont = {
  name: string;
  data: Buffer | ArrayBuffer;
  weight?: number;
  style?: string;
};

type CapturedImageResponseCall = {
  element: ReactElement<{ style?: { fontFamily?: string } }>;
  options?: {
    width?: number;
    height?: number;
    fonts?: CapturedFont[];
  };
};

const { imageResponseCalls } = vi.hoisted(() => ({
  imageResponseCalls: [] as CapturedImageResponseCall[],
}));

vi.mock("next/og", () => ({
  ImageResponse: class MockImageResponse {
    constructor(
      element: ReactElement<{ style?: { fontFamily?: string } }>,
      options?: CapturedImageResponseCall["options"],
    ) {
      imageResponseCalls.push({ element, options });
    }
  },
}));

import * as opengraph from "@/app/opengraph-image";
import * as twitter from "@/app/twitter-image";
import { renderStorefrontShareImage } from "./storefrontShareImageRenderer";

const TRUETYPE_MAGIC = Buffer.from([0x00, 0x01, 0x00, 0x00]);

// #597: OG e Twitter já divergiram uma vez (PNG roxo residual); as duas
// rotas renderizam a mesma capa compartilhada e não podem voltar a divergir.
describe("capa social compartilhada (#597)", () => {
  beforeEach(() => {
    imageResponseCalls.length = 0;
  });

  it("opengraph e twitter expõem o mesmo alt, tamanho e tipo", () => {
    expect(twitter.alt).toBe(opengraph.alt);
    expect(twitter.size).toEqual(opengraph.size);
    expect(twitter.contentType).toBe(opengraph.contentType);
  });

  it("tamanho e alt batem com o metadado usado nas páginas", () => {
    expect(opengraph.size).toEqual({
      width: storefrontShareImage.width,
      height: storefrontShareImage.height,
    });
    expect(opengraph.alt).toBe(storefrontShareImage.alt);
    expect(opengraph.contentType).toBe(storefrontShareImage.type);
  });

  it("embute os 4 pesos de Poppins (600, 700, 800, 900) e usa fontFamily Poppins", async () => {
    await renderStorefrontShareImage();

    expect(imageResponseCalls).toHaveLength(1);
    const { element, options } = imageResponseCalls[0];

    expect(element.props.style?.fontFamily).toBe("Poppins");
    expect(options?.width).toBe(storefrontShareImage.width);
    expect(options?.height).toBe(storefrontShareImage.height);

    const fonts = options?.fonts ?? [];
    expect(fonts).toHaveLength(4);
    expect(
      fonts.map(({ name, weight, style }) => ({ name, weight, style })),
    ).toEqual([
      { name: "Poppins", weight: 600, style: "normal" },
      { name: "Poppins", weight: 700, style: "normal" },
      { name: "Poppins", weight: 800, style: "normal" },
      { name: "Poppins", weight: 900, style: "normal" },
    ]);

    for (const font of fonts) {
      const buf = Buffer.isBuffer(font.data)
        ? font.data
        : Buffer.from(font.data);
      expect(buf.byteLength).toBeGreaterThan(0);
      expect(buf.subarray(0, 4).equals(TRUETYPE_MAGIC)).toBe(true);
    }
  });

  it("rotas opengraph-image e twitter-image renderizam com as mesmas fontes Poppins", async () => {
    await opengraph.default();
    await twitter.default();

    expect(imageResponseCalls).toHaveLength(2);
    const [ogCall, twitterCall] = imageResponseCalls;

    expect(ogCall.element.props.style?.fontFamily).toBe("Poppins");
    expect(twitterCall.element.props.style?.fontFamily).toBe("Poppins");
    expect(twitterCall.options?.fonts?.map((f) => f.weight)).toEqual(
      ogCall.options?.fonts?.map((f) => f.weight),
    );
    expect(twitterCall.options?.fonts?.map((f) => f.name)).toEqual([
      "Poppins",
      "Poppins",
      "Poppins",
      "Poppins",
    ]);
  });
});
