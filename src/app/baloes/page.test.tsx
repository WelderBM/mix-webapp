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
vi.mock("@/components/features/BalloonBuilder", () => ({ BalloonBuilder: () => null }));
vi.mock("@/components/features/CustomBalloonShelf", () => ({ CustomBalloonShelf: () => null }));

import BaloesPage from "./page";

afterEach(cleanup);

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
