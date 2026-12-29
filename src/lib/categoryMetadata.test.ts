import { describe, it, expect } from "vitest";
import { categoryMetadata } from "./categoryMetadata";
import { storefrontShareImage } from "./storefrontShareImage";
import { categoryEntries } from "./sitemapEntries";

describe("SEO das categorias (27/11)", () => {
  it("título com a cidade e canônico próprio", () => {
    const m = categoryMetadata({ id: "fitas", name: "Fitas" });
    expect(m.title).toBe("Fitas em Boa Vista");
    expect(m.alternates?.canonical).toBe("/categoria/fitas");
    expect(String(m.description)).toContain("Boa Vista");
    expect(m.openGraph?.url).toBe("/categoria/fitas");
    expect(m.openGraph?.images).toEqual([storefrontShareImage]);
    expect(m.description).toContain("Fitas na Mix Novidades");
    expect(m.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Fitas em Boa Vista | Mix Novidades",
      description: m.description,
    });
  });
  it("sitemap leva só as categorias ativas", () => {
    const out = categoryEntries(
      [{ id: "fitas", active: true }, { id: "velha", active: false }, { id: "sem" }],
      new Date(0)
    );
    expect(out.map((e) => e.url)).toEqual([expect.stringMatching(/\/categoria\/fitas$/)]);
  });
});
