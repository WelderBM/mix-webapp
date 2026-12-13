import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Regressão da auditoria 2026-12-11: vitrine sem roxo/rosa residual
// (identidade oficial vermelha; roxo é só da sub-marca Serviços Digitais).
//
// FOLLOW-UP: `src/app/meu-pedido/page.tsx`, `src/app/meu-pedido/[id]/page.tsx`,
// `src/components/features/CartSidebar.tsx` e
// `src/components/features/TrackingIcon.tsx` estão no PR #601 (paleta
// carrinho/meu-pedido) e ficaram fora desta fatia para não colidir. Após o
// merge do #601, adicionar esses arquivos nesta lista.
const FILES = ["src/components/views/EmptyStoreState.tsx"] as const;

describe("roxo/rosa residual da vitrine", () => {
  it.each(FILES)("%s não usa purple-/pink-/violet-/fuchsia- e usa tokens brand", (file) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    expect(source).not.toMatch(/\b(?:purple|pink|violet|fuchsia)-/);
    expect(source).toMatch(/(?:bg|text|border|ring)-brand(?:-secondary|-accent|-soft)?\b/);
  });
});
