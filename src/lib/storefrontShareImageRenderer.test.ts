import { describe, expect, it } from "vitest";
import * as opengraph from "@/app/opengraph-image";
import * as twitter from "@/app/twitter-image";
import { storefrontShareImage } from "./storefrontShareImage";

// #597: OG e Twitter já divergiram uma vez (PNG roxo residual); as duas
// rotas renderizam a mesma capa compartilhada e não podem voltar a divergir.
describe("capa social compartilhada (#597)", () => {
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
});
