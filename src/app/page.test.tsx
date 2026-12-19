import { expect, it, vi } from "vitest";
import { metadata } from "./page";

vi.mock("@/components/views/HomeClient", () => ({ default: () => null }));
vi.mock("@/lib/homeStorefront", () => ({ getHomeStorefront: vi.fn() }));

it("declara a raiz como URL canônica da home", () => {
  expect(metadata.alternates?.canonical).toBe("/");
});
