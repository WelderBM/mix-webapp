import { describe, it, expect } from "vitest";
import { SITE_URL } from "@/lib/siteUrl";
import robots from "./robots";

describe("robots", () => {
  it("permite a raiz e bloqueia /admin e /api/ para todos os robôs", () => {
    expect(robots().rules).toEqual({
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api/"],
    });
  });

  it("aponta para o sitemap do site", () => {
    expect(robots().sitemap).toBe(`${SITE_URL}/sitemap.xml`);
  });
});
