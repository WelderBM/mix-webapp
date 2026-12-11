import { describe, expect, it } from "vitest";
import { resolveStorefrontColors, STOREFRONT_COLORS } from "./storefront-theme";

describe("resolveStorefrontColors", () => {
  it("uses the approved palette when colors are absent or invalid", () => {
    expect(resolveStorefrontColors()).toEqual(STOREFRONT_COLORS);
    expect(resolveStorefrontColors({ primaryColor: "#12ggff", secondaryColor: "" })).toEqual(STOREFRONT_COLORS);
  });

  it("recognizes the exact legacy default pair regardless of casing and spacing", () => {
    expect(resolveStorefrontColors({
      primaryColor: " #7C3AED ",
      secondaryColor: "#16A34A",
      activeTheme: "default",
    })).toEqual(STOREFRONT_COLORS);
  });

  it("preserves valid personalized colors and expands shorthand for existing color helpers", () => {
    expect(resolveStorefrontColors({ primaryColor: "#AbC", secondaryColor: "#123456" })).toEqual({
      primary: "#aabbcc",
      secondary: "#123456",
    });
  });

  it("does not replace a lone legacy color or overwrite an active seasonal theme", () => {
    expect(resolveStorefrontColors({ primaryColor: "#7c3aed" })).toEqual({
      primary: "#7c3aed",
      secondary: STOREFRONT_COLORS.secondary,
    });
    expect(resolveStorefrontColors({
      primaryColor: "#7c3aed",
      secondaryColor: "#16a34a",
      activeTheme: "christmas",
    })).toEqual({ primary: "#7c3aed", secondary: "#16a34a" });
  });
});
