import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
});

it.each([
  [" https://loja.example/ ", "https://loja.example"],
  ["https://loja.example///", "https://loja.example"],
  ["https://loja.example", "https://loja.example"],
  ["   ", "https://www.mixnovidades.com"],
  ["", "https://www.mixnovidades.com"],
  [undefined, "https://www.mixnovidades.com"],
])("calcula SITE_URL com NEXT_PUBLIC_BASE_URL=%j", async (valor, esperado) => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", valor);

  const { SITE_URL } = await import("./siteUrl");
  expect(SITE_URL).toBe(esperado);
});
