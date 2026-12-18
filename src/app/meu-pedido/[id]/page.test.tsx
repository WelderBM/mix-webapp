// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { getDoc } from "firebase/firestore";
import { SITE_URL } from "@/lib/siteUrl";

// Regressão do PR #604: o "Precisa de ajuda?" do rastreio usava o número
// placeholder 5595991111111 e ignorava o número das Configurações.

const ORDER_ID = "ped 01#x&y";
const OFFICIAL = "5595984244194";

let whatsappNumber: string = OFFICIAL;

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: ORDER_ID }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => `/meu-pedido/${ORDER_ID}`,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(async () => ({
    exists: () => true,
    id: ORDER_ID,
    data: () => ({
      customerName: "Ana Souza",
      status: "processing",
      total: 10,
      items: [],
    }),
  })),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (selector: (s: { settings: { whatsappNumber: string } }) => unknown) =>
    selector({ settings: { whatsappNumber } }),
}));

import OrderTrackingPage from "./page";

async function helpLink() {
  render(<OrderTrackingPage />);
  return (await screen.findByText(/Precisa de ajuda\? Fale conosco/)).closest("a") as HTMLAnchorElement;
}

beforeEach(() => {
  whatsappNumber = OFFICIAL;
});
afterEach(cleanup);

it("anuncia o carregamento enquanto a busca do pedido está pendente (#821)", () => {
  vi.mocked(getDoc).mockImplementationOnce(() => new Promise(() => {}));
  render(<OrderTrackingPage />);

  expect(screen.getByRole("status").textContent).toBe("Carregando seu pedido…");
});

describe("meu-pedido/[id] — ajuda pelo WhatsApp (#604)", () => {
  it("abre o WhatsApp oficial com o link do pedido codificado", async () => {
    const link = await helpLink();
    expect(link).not.toBeNull();

    const expectedText = `Oi! Vim pelo site da Mix: ${SITE_URL}/meu-pedido?id=${encodeURIComponent(ORDER_ID)}`;
    expect(link.getAttribute("href")).toBe(
      `https://wa.me/${OFFICIAL}?text=${encodeURIComponent(expectedText)}`,
    );
    expect(link.getAttribute("href")).not.toContain("5595991111111");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("não aninha <button> dentro de <a>", async () => {
    const link = await helpLink();
    expect(link.querySelector("button")).toBeNull();
    expect(document.querySelector("a button, button a")).toBeNull();
  });

  it("usa o número vindo das Configurações", async () => {
    whatsappNumber = "+55 (95) 98888-7777";
    const link = await helpLink();
    expect(link.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/5595988887777\?text=/);
  });

  it("número vazio nas Configurações cai no oficial", async () => {
    whatsappNumber = "";
    const link = await helpLink();
    expect(link.getAttribute("href")).toMatch(new RegExp(`^https://wa\\.me/${OFFICIAL}\\?text=`));
  });
});
