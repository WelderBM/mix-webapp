import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");

describe("animação shake", () => {
  it("mantém os keyframes", () => {
    expect(css).toMatch(/@keyframes\s+shake\s*\{/);
  });

  it("só aplica .animate-shake sem preferência por movimento reduzido", () => {
    expect(css.match(/\.animate-shake\b/g)).toHaveLength(1);
    expect(css).toMatch(
      /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{\s*\.animate-shake\s*\{\s*animation\s*:\s*shake\s+0\.4s\b/,
    );
  });
});
