// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Badge, type BadgeTone } from "./badge";

// PR #605 — o tom `pink` é chave legada (RIBBON em status-badge.tsx), mas a
// cor saiu do rosa e virou vinho da marca. A borda ficou em /60 por
// contraste (~4,1:1 contra o branco; /25 era quase invisível e /45 foi
// rejeitado na revisão).

const ALL_TONES: BadgeTone[] = [
  "neutral",
  "info",
  "success",
  "warning",
  "danger",
  "brand",
  "accent",
  "pink",
  "teal",
];

// Qualquer utilitário Tailwind de roxo/rosa, com ou sem prefixo de
// propriedade (bg-, text-, border-, from-, via-, to-, fill-, stroke-, ring-…)
// e com ou sem opacidade.
const PURPLE_PINK = /(?:^|[\s:])(?:[a-z]+-)*(?:purple|pink|fuchsia|violet)-(?:50|[1-9]00|950)\b/;
// Gradiente de qualquer tipo (o badge da marca é cor sólida).
const GRADIENT = /(?:^|[\s:])(?:bg-gradient-|bg-linear-|bg-radial-|bg-conic-|from-|via-|to-(?!\[))/;

function badgeClasses(tone: BadgeTone) {
  const { getByText } = render(<Badge tone={tone}>{`tom ${tone}`}</Badge>);
  return getByText(`tom ${tone}`);
}

describe("Badge — tons da marca", () => {
  it("tone pink usa borda vinho /60, fundo branco e texto brand-accent", () => {
    const el = badgeClasses("pink");
    expect(el).toHaveClass("border-brand-accent/60", "bg-white", "text-brand-accent");
    expect(el.className).not.toMatch(/border-brand-accent\/25\b/);
    expect(el.className).not.toMatch(/border-brand-accent\/45\b/);
  });

  it("tone brand usa os tokens brand (borda, fundo soft, texto accent)", () => {
    const el = badgeClasses("brand");
    expect(el).toHaveClass("border-brand/20", "bg-brand-soft", "text-brand-accent");
  });

  it.each(ALL_TONES)("tone %s não tem roxo/rosa nem gradiente", (tone) => {
    const el = badgeClasses(tone);
    expect(el.className).not.toMatch(PURPLE_PINK);
    expect(el.className).not.toMatch(GRADIENT);
  });

  it("variantes padrão (sem tone) também não têm roxo/rosa nem gradiente", () => {
    for (const variant of ["default", "secondary", "destructive", "outline"] as const) {
      const { getByText } = render(<Badge variant={variant}>{`v ${variant}`}</Badge>);
      const cls = getByText(`v ${variant}`).className;
      expect(cls).not.toMatch(PURPLE_PINK);
      expect(cls).not.toMatch(GRADIENT);
    }
  });
});

describe("Badge — movimento reduzido", () => {
  it("mantém a transição e respeita prefers-reduced-motion com e sem tone", () => {
    const { getByText } = render(<Badge>Padrão</Badge>);
    for (const el of [getByText("Padrão"), badgeClasses("brand")]) {
      expect(el).toHaveClass("transition-[color,box-shadow]", "motion-reduce:transition-none");
    }
  });
});
