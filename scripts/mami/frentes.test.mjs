import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  checkChangedFiles,
  cleanupDecision,
  closeEntry,
  findCollisions,
  readRegistry,
  registerEntry,
  summarize,
  targetsOverlap,
  updateRegistry,
  validateEntry,
} from "./frentes.mjs";

const NOW = new Date("2026-12-13T20:00:00-04:00");
const frenteA = {
  agent: "claude",
  issue: 671,
  branch: "feat/frentes-671",
  worktree: "/home/agente/mix-webapp-wt1",
  targets: ["scripts/mami/frentes.mjs", "docs/mami/frentes.md"],
};
const frenteB = {
  agent: "codex",
  issue: 672,
  branch: "fix/hero-672",
  worktree: "/home/agente/mix-webapp-wt2",
  targets: ["src/components/Hero.tsx"],
};
const empty = { version: 1, entries: [] };

describe("validateEntry (fail-closed)", () => {
  it("aceita frente completa e normaliza alvos", () => {
    const e = validateEntry({ ...frenteA, targets: ["./scripts//mami/frentes.mjs"] }, NOW);
    expect(e.targets).toEqual(["scripts/mami/frentes.mjs"]);
    expect(e.status).toBe("active");
    expect(e.startedAt).toBe(NOW.toISOString());
  });

  it("recusa sem agente, sem alvos, branch protegida e worktree relativo", () => {
    expect(() => validateEntry({ ...frenteA, agent: " " })).toThrow(/agent/);
    expect(() => validateEntry({ ...frenteA, targets: [] })).toThrow(/targets/);
    expect(() => validateEntry({ ...frenteA, targets: undefined })).toThrow(/targets/);
    expect(() => validateEntry({ ...frenteA, branch: "dev" })).toThrow(/dev/);
    expect(() => validateEntry({ ...frenteA, branch: "master" })).toThrow(/master/);
    expect(() => validateEntry({ ...frenteA, worktree: "mix-wt1" })).toThrow(/worktree/);
  });

  it("recusa alvo que escapa do repo, duplicado, esparso e data irreal", () => {
    expect(() => validateEntry({ ...frenteA, targets: ["../fora.txt"] })).toThrow(/target/);
    expect(() => validateEntry({ ...frenteA, targets: ["/etc/passwd"] })).toThrow(/target/);
    expect(() => validateEntry({ ...frenteA, targets: ["a.ts", "./a.ts"] })).toThrow(/duplicados/);
    expect(() => validateEntry({ ...frenteA, targets: Array(1) })).toThrow(/target/);
    expect(() => validateEntry({ ...frenteA, startedAt: "2026-02-30T00:00:00Z" })).toThrow(/startedAt/);
  });
});

describe("targetsOverlap", () => {
  it("mesmo arquivo e ancestral/descendente colidem; prefixo sem fronteira não", () => {
    expect(targetsOverlap("src/a.ts", "src/a.ts")).toBe(true);
    expect(targetsOverlap("src", "src/a.ts")).toBe(true);
    expect(targetsOverlap("src/a.ts", "src")).toBe(true);
    expect(targetsOverlap("src/a.ts", "src/a.ts.bak")).toBe(false);
    expect(targetsOverlap("src/a.ts", "src/b.ts")).toBe(false);
  });
});

describe("registerEntry / colisão (caos: duas frentes, mesmo arquivo)", () => {
  it("registra frentes isoladas e resume a fração", () => {
    let r = registerEntry(empty, frenteA, NOW);
    r = registerEntry(r, frenteB, NOW);
    expect(summarize(r.entries)).toMatchObject({
      active: 2, isolated: 2, fraction: "2/2", collisions: [],
    });
  });

  it("segunda frente no mesmo arquivo é detectada no registro, antes do push", () => {
    const r = registerEntry(empty, frenteA, NOW);
    expect(() => registerEntry(r, {
      ...frenteB, targets: ["scripts/mami/frentes.mjs"],
    }, NOW)).toThrow(/colisão com frente ativa.*alvo sobreposto/);
    // diretório ancestral também colide
    expect(() => registerEntry(r, {
      ...frenteB, targets: ["scripts/mami"],
    }, NOW)).toThrow(/alvo sobreposto/);
  });

  it("mesma branch ou mesmo worktree colidem mesmo com alvos distintos", () => {
    const r = registerEntry(empty, frenteA, NOW);
    expect(() => registerEntry(r, { ...frenteB, branch: frenteA.branch }, NOW))
      .toThrow(/mesma branch/);
    expect(() => registerEntry(r, { ...frenteB, worktree: `${frenteA.worktree}/` }, NOW))
      .toThrow(/mesmo worktree/);
  });

  it("frente arquivada libera branch, worktree e alvos", () => {
    let r = registerEntry(empty, frenteA, NOW);
    r = closeEntry(r, frenteA.branch, {
      status: "merged", mergedSha: "a".repeat(40),
    }, NOW);
    const r2 = registerEntry(r, { ...frenteB, targets: frenteA.targets }, NOW);
    expect(summarize(r2.entries)).toMatchObject({ active: 1, isolated: 1, merged: 1 });
  });

  it("registro legado com colisão aparece em findCollisions/summarize", () => {
    const entries = [
      validateEntry(frenteA, NOW),
      validateEntry({ ...frenteB, targets: ["docs/mami/frentes.md"] }, NOW),
    ];
    expect(findCollisions(entries)).toHaveLength(1);
    expect(summarize(entries)).toMatchObject({ active: 2, isolated: 0, fraction: "0/2" });
  });
});

describe("checkChangedFiles (prova antes do push)", () => {
  const registry = registerEntry(registerEntry(empty, frenteA, NOW), frenteB, NOW);

  it("arquivos dentro do escopo declarado passam", () => {
    expect(checkChangedFiles(registry.entries, frenteA.branch, [
      "scripts/mami/frentes.mjs", "docs/mami/frentes.md",
    ])).toEqual({ ok: true, violations: [] });
  });

  it("tocar alvo de outra frente ou sair do escopo falha fechado", () => {
    const r = checkChangedFiles(registry.entries, frenteA.branch, [
      "src/components/Hero.tsx",
    ]);
    expect(r.ok).toBe(false);
    expect(r.violations.join(" ")).toMatch(/alvo de outra frente ativa/);
    expect(r.violations.join(" ")).toMatch(/fora dos alvos declarados/);
  });

  it("frente não registrada não passa", () => {
    expect(checkChangedFiles(registry.entries, "feat/sem-registro", ["a.ts"]).ok).toBe(false);
  });
});

describe("closeEntry / cleanupDecision (sem apagar não mergeado)", () => {
  it("merged exige SHA; abandoned exige motivo; arquivar não apaga", () => {
    const r = registerEntry(empty, frenteA, NOW);
    expect(() => closeEntry(r, frenteA.branch, { status: "merged" }, NOW)).toThrow(/mergedSha/);
    expect(() => closeEntry(r, frenteA.branch, { status: "abandoned" }, NOW)).toThrow(/closeReason/);
    const closed = closeEntry(r, frenteA.branch, {
      status: "abandoned", reason: "pausada; trabalho fica na branch",
    }, NOW);
    expect(closed.entries).toHaveLength(1);
    expect(closed.entries[0].status).toBe("abandoned");
    expect(() => closeEntry(closed, frenteA.branch, { status: "merged", mergedSha: "a".repeat(40) }, NOW))
      .toThrow(/nenhuma frente ativa/);
  });

  it("só mergeada+limpa+sem PR+fora da keep-list é elegível; desconhecido barra", () => {
    const merged = { ...validateEntry(frenteA, NOW), status: "merged" };
    const ok = { workingTreeClean: true, mergedIntoDev: true, openPr: false, keepListed: false };
    expect(cleanupDecision(merged, ok)).toEqual({ eligible: true, reasons: [] });
    expect(cleanupDecision(merged, { ...ok, openPr: undefined }).eligible).toBe(false);
    expect(cleanupDecision(merged, { ...ok, workingTreeClean: false }).eligible).toBe(false);
    const abandoned = { ...merged, status: "abandoned" };
    const d = cleanupDecision(abandoned, ok);
    expect(d.eligible).toBe(false);
    expect(d.reasons.join(" ")).toMatch(/preservado/);
    expect(cleanupDecision(validateEntry(frenteA, NOW), ok).eligible).toBe(false);
  });
});

describe("persistência (registro compartilhado entre worktrees)", () => {
  let file;
  beforeEach(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "frentes-"));
    file = path.join(dir, "sub", "mami-frentes.json");
  });

  it("inexistente = vazio; update grava e relê sem perder entradas", async () => {
    expect(await readRegistry(file)).toEqual({ version: 1, entries: [] });
    await updateRegistry(file, (r) => registerEntry(r, frenteA, NOW));
    await updateRegistry(file, (r) => registerEntry(r, frenteB, NOW));
    const r = await readRegistry(file);
    expect(r.entries.map((e) => e.branch)).toEqual([frenteA.branch, frenteB.branch]);
    expect(JSON.parse(await readFile(file, "utf8")).entries).toHaveLength(2);
  });

  it("registro corrompido ou entrada inválida falha fechado", async () => {
    await updateRegistry(file, (r) => r);
    await writeFile(file, "{quebrado", "utf8");
    await expect(readRegistry(file)).rejects.toThrow(/JSON válido/);
    await writeFile(file, JSON.stringify({ version: 1, entries: [{ agent: "x" }] }), "utf8");
    await expect(readRegistry(file)).rejects.toThrow(/branch/);
  });

  it("colisão no update não grava nada", async () => {
    await updateRegistry(file, (r) => registerEntry(r, frenteA, NOW));
    await expect(updateRegistry(file, (r) => registerEntry(r, {
      ...frenteB, targets: frenteA.targets,
    }, NOW))).rejects.toThrow(/colisão/);
    expect((await readRegistry(file)).entries).toHaveLength(1);
  });
});

describe("regressões da revisão cruzada", () => {
  it("check sem arquivos não prova nada; ancestral do alvo não passa", () => {
    const r = registerEntry(empty, frenteA, NOW);
    expect(checkChangedFiles(r.entries, frenteA.branch, []).ok).toBe(false);
    expect(checkChangedFiles(r.entries, frenteA.branch, ["scripts"]).ok).toBe(false);
    expect(checkChangedFiles(r.entries, frenteA.branch, ["scripts/mami"]).ok).toBe(false);
  });

  it("registro já inconsistente barra check e novo registro", () => {
    const entries = [
      validateEntry(frenteA, NOW),
      validateEntry({ ...frenteB, targets: ["docs/mami/frentes.md"] }, NOW),
    ];
    expect(checkChangedFiles(entries, frenteA.branch, ["scripts/mami/frentes.mjs"]).ok).toBe(false);
    expect(() => registerEntry({ version: 1, entries }, {
      agent: "gemini", branch: "feat/outra", worktree: "/tmp/wt9", targets: ["src/x.ts"],
    }, NOW)).toThrow(/já inconsistente/);
    const dup = [validateEntry(frenteA, NOW), validateEntry({ ...frenteA, agent: "codex" }, NOW)];
    expect(checkChangedFiles(dup, frenteA.branch, ["scripts/mami/frentes.mjs"]).ok).toBe(false);
  });

  it("close sem status ou active é recusado; branch inválida também", () => {
    const r = registerEntry(empty, frenteA, NOW);
    expect(() => closeEntry(r, frenteA.branch, {}, NOW)).toThrow(/merged ou abandoned/);
    expect(() => closeEntry(r, frenteA.branch, { status: "active" }, NOW)).toThrow(/merged ou abandoned/);
    for (const branch of ["feat//x", "feat/x/", "feat/x.lock", "feat/.x"]) {
      expect(() => validateEntry({ ...frenteA, branch }, NOW)).toThrow(/branch/);
    }
  });

  it("version desconhecida do registro falha fechado", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "frentes-"));
    const file = path.join(dir, "reg.json");
    await writeFile(file, JSON.stringify({ version: 99, entries: [] }), "utf8");
    await expect(readRegistry(file)).rejects.toThrow(/version/);
  });
});

describe("CLI contra git real (caos ponta a ponta)", () => {
  it("registra, detecta colisão e check deriva alterados do git", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "frentes-cli-"));
    const git = (args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    const cli = (args) => {
      try {
        return { code: 0, out: execFileSync("node", [path.resolve("scripts/mami/frentes.mjs"), ...args], { cwd: dir, encoding: "utf8" }) };
      } catch (err) {
        return { code: err.status, out: `${err.stdout ?? ""}${err.stderr ?? ""}` };
      }
    };
    git(["init", "-b", "dev"]);
    git(["config", "user.email", "teste@mix.local"]);
    git(["config", "user.name", "Teste"]);
    await writeFile(path.join(dir, "a.txt"), "a\n");
    git(["add", "."]); git(["commit", "-m", "base"]);
    git(["checkout", "-b", "feat/a"]);
    const reg = path.join(dir, "reg.json");
    // reg.json dentro do repo sujaria o worktree; registro real fica no git-common-dir
    const regFile = path.join(dir, ".git", "mami-frentes.json");
    void reg;
    expect(cli(["register", "--file", regFile, "--agent", "claude", "--branch", "feat/a",
      "--worktree", dir, "--target", "a.txt"]).code).toBe(0);
    // branch declarada errada é recusada contra o git real
    expect(cli(["register", "--file", regFile, "--agent", "codex", "--branch", "feat/errada",
      "--worktree", dir, "--target", "b.txt"]).out).toMatch(/branch real/);
    // segunda frente no mesmo arquivo: colisão antes de qualquer push
    const colisao = cli(["register", "--file", regFile, "--agent", "codex", "--branch", "feat/a",
      "--worktree", dir, "--target", "a.txt"]);
    expect(colisao.code).toBe(2);
    // check sem --changed deriva do git: só a.txt alterado passa
    await writeFile(path.join(dir, "a.txt"), "a2\n");
    expect(cli(["check", "--file", regFile, "--branch", "feat/a"]).code).toBe(0);
    // sair do escopo declarado barra
    await writeFile(path.join(dir, "fora.txt"), "x\n");
    const fora = cli(["check", "--file", regFile, "--branch", "feat/a"]);
    expect(fora.code).toBe(2);
    expect(fora.out).toMatch(/fora dos alvos/);
  });
});
