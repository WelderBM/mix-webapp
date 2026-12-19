// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

// O layout chama Inter()/Poppins() no topo do módulo; fora do build do Next
// o loader de fontes não existe.
vi.mock("next/font/google", () => ({
  Inter: () => ({ className: "inter", variable: "--font-inter" }),
  Poppins: () => ({ className: "poppins", variable: "--mix-font-store" }),
}));

vi.mock("@/lib/firebase", () => ({ db: {}, auth: {}, storage: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(async () => ({ exists: () => false, data: () => ({}) })),
  getDocs: vi.fn(async () => ({ docs: [], empty: true })),
  onSnapshot: vi.fn(() => () => {}),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  limit: vi.fn(() => ({})),
}));
vi.mock("firebase/auth", () => ({
  getAuth: vi.fn(() => ({})),
  onAuthStateChanged: vi.fn(() => () => {}),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

import OrganizationJsonLd from "./OrganizationJsonLd";
import { metadata } from "@/app/layout";

// Regressão do PR #604: handle oficial é @lojamixnovidades; os antigos
// (@mixnovidades, mixnovidades_rr) apontavam pra perfis que não são da loja.
const OFFICIAL_INSTAGRAM = "https://instagram.com/lojamixnovidades";
const OLD_SAME_AS = ["https://instagram.com/mixnovidades_rr", "https://instagram.com/mixnovidades"];

afterEach(cleanup);

function parsedJsonLd() {
  const { container } = render(<OrganizationJsonLd />);
  const script = container.querySelector('script[type="application/ld+json"]');
  expect(script).not.toBeNull();
  return JSON.parse(script!.textContent ?? "");
}

describe("OrganizationJsonLd — handle oficial (#604)", () => {
  it("sameAs aponta só pro Instagram oficial", () => {
    const parsed = parsedJsonLd();
    expect(parsed.sameAs).toEqual([OFFICIAL_INSTAGRAM]);
    for (const old of OLD_SAME_AS) expect(parsed.sameAs).not.toContain(old);
  });

  it("telefone é o WhatsApp oficial", () => {
    expect(parsedJsonLd().telephone).toBe("+5595984244194");
  });
});

describe("layout metadata — twitter.creator (#604)", () => {
  it("usa o handle oficial", () => {
    const twitter = metadata.twitter as { creator?: string };
    expect(twitter.creator).toBe("@lojamixnovidades");
    expect(twitter.creator).not.toBe("@mixnovidades");
  });
});
