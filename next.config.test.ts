import { describe, expect, it } from "vitest";
import nextConfig from "./next.config";

describe("next.config headers (#636)", () => {
  it("X-Robots-Tag noindex + Referrer-Policy no-referrer em /meu-pedido/:path*", async () => {
    expect(nextConfig.headers).toBeTypeOf("function");
    const headers = await nextConfig.headers?.();
    expect(headers).toEqual([
      {
        source: "/meu-pedido/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ]);
  });
});
