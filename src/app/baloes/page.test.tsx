// @vitest-environment happy-dom
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/layout/StoreHeader", () => ({ StoreHeader: () => null }));
let pendingBuilder: Promise<void> | null = null;
vi.mock("@/components/features/BalloonBuilder", () => ({
  BalloonBuilder: () => {
    if (pendingBuilder != null) throw pendingBuilder;
    return null;
  },
}));
vi.mock("@/components/features/CustomBalloonShelf", () => ({ CustomBalloonShelf: () => null }));

import BaloesPage from "./page";

afterEach(() => {
  pendingBuilder = null;
  cleanup();
});

it("/baloes — anuncia o carregamento sem alterar o bloco visual (#987)", () => {
  pendingBuilder = new Promise<void>(() => {});
  render(<BaloesPage />);

  const status = screen.getByRole("status");
  expect(status.textContent).toContain("Carregando página de balões");
  expect(status.querySelector(".sr-only")?.textContent).toBe("Carregando página de balões…");
  expect(status.classList).toContain("min-h-screen");
  expect(status.classList).toContain("bg-slate-50");
});

describe("/baloes — contraste sobre fundo #FDECEC (#669, #687)", () => {
  it("mantém texto normal em text-slate-600 (6,64:1 AA) sobre bg-[#FDECEC], nunca text-slate-500 (4,17:1)", () => {
    render(<BaloesPage />);

    const intro = screen.getByText(/Personalize seus balões do seu jeito!/);
    const introClasses = (intro.getAttribute("class") ?? "").split(/\s+/);
    expect(introClasses).toContain("text-slate-600");
    expect(introClasses).not.toContain("text-slate-500");

    const headerClasses = (intro.parentElement?.getAttribute("class") ?? "").split(/\s+/);
    expect(headerClasses).toContain("bg-[#FDECEC]");

    for (const copy of [
      /De 5" a 39"/,
      /melhores marcas do mercado/,
      /arranjos únicos que combinam com sua festa/,
    ]) {
      const cardText = screen.getByText(copy);
      const cardClasses = (cardText.getAttribute("class") ?? "").split(/\s+/);
      expect(cardClasses).toContain("text-slate-600");
      expect(cardClasses).not.toContain("text-slate-500");
    }
  });
});

describe("/baloes — título sem emoji órfão (#734, #736)", () => {
  it("mantém o h1 com texto completo e mantém 'Balões 🎈' juntos em span com whitespace-nowrap", () => {
    render(<BaloesPage />);

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Orçamento de Balões 🎈",
    });
    expect(heading.textContent).toBe("Orçamento de Balões 🎈");

    const nowrapSpan = heading.querySelector("span.whitespace-nowrap");
    expect(nowrapSpan).not.toBeNull();
    expect(nowrapSpan?.textContent).toBe("Balões 🎈");
    const spanClasses = (nowrapSpan?.getAttribute("class") ?? "").split(/\s+/);
    expect(spanClasses).toContain("whitespace-nowrap");
    expect(spanClasses).not.toContain("hidden");
  });
});
