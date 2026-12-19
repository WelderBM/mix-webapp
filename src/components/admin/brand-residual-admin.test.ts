import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Regressão F2a (2026-12-12): admin sem roxo/rosa residual — identidade
// oficial vermelha; roxo é só da sub-marca Serviços Digitais Mix.
//
// FOLLOW-UP: `src/app/admin/page.tsx` ficou FORA desta fatia por colisão com o
// PR #603 (que mexe no mesmo arquivo). Ainda restam lá o spinner do fallback
// (`text-purple-600`) e o CTA "Lançar produtos" (`bg-purple-600
// hover:bg-purple-700`). Após o merge do #603: trocar por `text-brand` /
// `bg-brand hover:bg-brand-secondary` e reintroduzir o arquivo nesta lista.
const FILES = [
  "src/app/admin/batch-import/page.tsx",
  "src/components/admin/AdminNav.tsx",
  "src/components/admin/AdminLogin.tsx",
  "src/components/admin/AdminAuthGate.tsx",
  "src/components/admin/ConfigTab.tsx",
  "src/components/admin/TagManager.tsx",
  "src/components/admin/CategoryManager.tsx",
  "src/components/admin/OrdersTab.tsx",
] as const;

describe("roxo/rosa residual do admin (F2a)", () => {
  it.each(FILES)("%s não usa purple-/pink-/violet-/fuchsia- e usa tokens brand", (file) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    expect(source).not.toMatch(/\b(?:purple|pink|violet|fuchsia)-/);
    expect(source).toMatch(
      /(?:bg|text|border|ring|accent)-brand(?:-secondary|-accent|-soft)?\b/
    );
  });

  it("src/app/admin/layout.tsx não usa purple-/pink-/violet-/fuchsia-", () => {
    const source = readFileSync(
      join(process.cwd(), "src/app/admin/layout.tsx"),
      "utf8"
    );
    expect(source).not.toMatch(/\b(?:purple|pink|violet|fuchsia)-/);
  });
});
