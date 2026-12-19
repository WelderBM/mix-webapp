import { describe, expect, it } from "vitest";
import { metadata } from "./layout";

describe("meu-pedido/layout metadata (#636)", () => {
  it("noindex/nofollow + no-referrer em toda a rota de rastreio", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.referrer).toBe("no-referrer");
  });
});
