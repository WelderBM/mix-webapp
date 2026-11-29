import { describe, expect, it } from "vitest";
import {
  STORE_ADDRESS,
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
  postalAddressJsonLd,
} from "./storeAddress";

describe("storeAddress (#448)", () => {
  it("usa o CEP e o bairro decididos pelo dono", () => {
    expect(STORE_ADDRESS.postalCode).toBe("69314-543");
    expect(STORE_ADDRESS.neighborhood).toBe("Doutor Sílvio Botelho");
  });

  it("monta a linha completa e o link do Maps com o mesmo endereço", () => {
    expect(STORE_ADDRESS_LINE).toBe(
      "Rua Pedro Aldemar Bantim, 945 - Doutor Sílvio Botelho - Boa Vista - RR"
    );
    expect(decodeURIComponent(STORE_MAPS_URL)).toContain("Doutor Sílvio Botelho");
    expect(decodeURIComponent(STORE_MAPS_URL)).toContain("69314-543");
  });

  it("gera o PostalAddress do JSON-LD", () => {
    expect(postalAddressJsonLd()).toEqual({
      "@type": "PostalAddress",
      streetAddress: "Rua Pedro Aldemar Bantim, 945",
      addressLocality: "Boa Vista",
      addressRegion: "RR",
      postalCode: "69314-543",
      addressCountry: "BR",
    });
  });
});
