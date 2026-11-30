import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { getHomeStorefront } from "@/lib/homeStorefront";

vi.mock("@/lib/homeStorefront", () => ({ getHomeStorefront: vi.fn() }));

describe("GET /catalogo/vitrines", () => {
  afterEach(() => vi.restoreAllMocks());

  it("devolve só os recortes resolvidos, sem as configurações", async () => {
    const shelves = { fitas: [{ id: "f", name: "Fita" }] };
    vi.mocked(getHomeStorefront).mockResolvedValueOnce({
      settings: { id: "general" }, shelves,
    } as unknown as Awaited<ReturnType<typeof getHomeStorefront>>);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ shelves });
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=600");
  });

  it("devolve 503 sem cache após falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getHomeStorefront).mockRejectedValueOnce(new Error("offline"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
