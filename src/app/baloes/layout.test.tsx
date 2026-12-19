import { describe, expect, it } from "vitest";
import { metadata } from "./layout";

describe("baloes/layout metadata (#1031)", () => {
  it("aponta o canonical e o Open Graph para /baloes", () => {
    expect(metadata.alternates?.canonical).toBe("/baloes");
    expect(metadata.openGraph?.url).toBe("/baloes");
  });

  it("usa o título e a descrição de balões no cartão do Twitter", () => {
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Orçamento de Balões | Mix Novidades",
      description:
        "Personalize balões para sua festa em Boa Vista. Orçamento rápido via WhatsApp.",
    });
  });
});
