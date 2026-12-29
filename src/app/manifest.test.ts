import { describe, expect, it } from "vitest";
import manifest from "./manifest";

describe("manifest", () => {
  it("declara o português do Brasil como idioma", () => {
    expect(manifest().lang).toBe("pt-BR");
  });

  it("preserva o nome, a cor do tema e os três ícones do app", () => {
    const app = manifest();

    expect(app.name).toBe("Mix Novidades WebApp");
    expect(app.theme_color).toBe("#E3141E");
    expect(app.icons).toEqual([
      { src: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icon-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ]);
  });
});
