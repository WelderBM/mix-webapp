import { describe, expect, it } from "vitest";
import { metadata } from "./layout";

describe("fitas/layout metadata (#1029)", () => {
  it("aponta o canonical e a URL do Open Graph para /fitas", () => {
    expect(metadata.alternates?.canonical).toBe("/fitas");
    expect(metadata.openGraph?.url).toBe("/fitas");
  });

  it("usa o título e a descrição de fitas no cartão do Twitter", () => {
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Fitas em Boa Vista | Mix Novidades",
      description:
        "Fitas de cetim, decorativas e para laço, por metro ou rolo fechado.",
    });
  });
});
