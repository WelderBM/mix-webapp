import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  appendEntry,
  parseArgs,
  readLedger,
  validateEntry,
  verifyLedger,
} from "./merge-ledger.mjs";

const SHA = "a".repeat(40);
const valid = {
  sha: SHA,
  pr: 614,
  checks: [
    { name: "ci", conclusion: "success" },
    { name: "tsc", conclusion: "success" },
  ],
  reviewer: "codex",
  verdict: "approved",
  blockers: 0,
  reason: "CI verde e revisão cruzada 0 bloqueantes",
  timestamp: "2026-12-12T21:20:57-04:00",
};

describe("validateEntry (fail-closed)", () => {
  it("aceita entrada completa aprovada e normaliza", () => {
    const entry = validateEntry({ ...valid, sha: SHA.toUpperCase() });
    expect(entry.sha).toBe(SHA);
    expect(entry.verdict).toBe("approved");
  });

  it("recusa approved sem checks", () => {
    expect(() => validateEntry({ ...valid, checks: [] })).toThrow(/checks/);
    expect(() => validateEntry({ ...valid, checks: undefined })).toThrow(
      /checks/,
    );
  });

  it("recusa approved com check pendente ou falho", () => {
    for (const conclusion of ["pending", "failure", "cancelled", "skipped"]) {
      expect(() =>
        validateEntry({
          ...valid,
          checks: [{ name: "ci", conclusion }],
        }),
      ).toThrow(/approved recusado/);
    }
  });

  it("recusa approved com bloqueantes abertos", () => {
    expect(() => validateEntry({ ...valid, blockers: 1 })).toThrow(
      /bloqueante/,
    );
  });

  it("recusa sem revisor, sem motivo, sha curto e veredito desconhecido", () => {
    expect(() => validateEntry({ ...valid, reviewer: " " })).toThrow(
      /reviewer/,
    );
    expect(() => validateEntry({ ...valid, reason: "" })).toThrow(/reason/);
    expect(() => validateEntry({ ...valid, sha: "abc123" })).toThrow(/sha/);
    expect(() => validateEntry({ ...valid, verdict: "ok" })).toThrow(
      /verdict/,
    );
    expect(() => validateEntry({ ...valid, pr: 0 })).toThrow(/pr/);
  });

  it("blockers ausente não vira zero; array esparso e data irreal falham", () => {
    const { blockers, ...semBlockers } = valid;
    expect(() => validateEntry(semBlockers)).toThrow(/blockers/);
    expect(() => validateEntry({ ...valid, checks: Array(1) })).toThrow(/checks/);
    expect(() =>
      validateEntry({ ...valid, timestamp: "2026-02-30T00:00:00Z" }),
    ).toThrow(/timestamp/);
  });

  it("approved exige os checks requeridos pelo chamador", () => {
    expect(() =>
      validateEntry(valid, new Date(), { requiredChecks: ["ci", "e2e"] }),
    ).toThrow(/check exigido ausente: e2e/);
  });

  it("permite registrar rejected/blocked com checks não verdes", () => {
    const entry = validateEntry({
      ...valid,
      verdict: "blocked",
      blockers: 3,
      checks: [{ name: "ci", conclusion: "failure" }],
    });
    expect(entry.verdict).toBe("blocked");
  });
});

describe("appendEntry / readLedger / verifyLedger", () => {
  let file;
  beforeEach(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "merge-ledger-"));
    file = path.join(dir, "sub", "merge-ledger.jsonl");
  });

  it("acrescenta sem reescrever e relê as entradas", async () => {
    await appendEntry(file, valid);
    await appendEntry(file, { ...valid, sha: "b".repeat(40), pr: 615 });
    const entries = await readLedger(file);
    expect(entries.map((e) => e.pr)).toEqual([614, 615]);
    const raw = await readFile(file, "utf8");
    expect(raw.trim().split("\n")).toHaveLength(2);
    expect(await verifyLedger(file)).toEqual({
      total: 2,
      approved: 2,
      duplicates: [],
      incomplete: [],
      ok: true,
    });
    const incomplete = await verifyLedger(file, { requiredChecks: ["e2e"] });
    expect(incomplete.ok).toBe(false);
    expect(incomplete.incomplete).toHaveLength(2);
  });

  it("recusa SHA duplicado (merge não conta duas vezes)", async () => {
    await appendEntry(file, valid);
    await expect(appendEntry(file, valid)).rejects.toThrow(/duplicado/);
  });

  it("duplicata preexistente e timestamp histórico ausente falham fechado", async () => {
    const line = JSON.stringify(validateEntry(valid));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${line}\n${line}\n`);
    await expect(
      appendEntry(file, { ...valid, sha: "d".repeat(40) }),
    ).rejects.toThrow(/duplicado/);
    const { timestamp, ...semTimestamp } = validateEntry(valid);
    await writeFile(file, `${JSON.stringify(semTimestamp)}\n`);
    await expect(readLedger(file)).rejects.toThrow(/timestamp/);
  });

  it("ledger inexistente lê como vazio; corrompido falha fechado", async () => {
    expect(await readLedger(file)).toEqual([]);
    await appendEntry(file, valid);
    const raw = await readFile(file, "utf8");
    await writeFile(file, `${raw}nao-e-json\n`);
    await expect(readLedger(file)).rejects.toThrow(/não é JSON/);
    await expect(
      appendEntry(file, { ...valid, sha: "c".repeat(40) }),
    ).rejects.toThrow(/não é JSON/);
  });
});

describe("concorrência e newline final", () => {
  let file;
  beforeEach(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "merge-ledger-"));
    file = path.join(dir, "merge-ledger.jsonl");
  });

  it("dois appends simultâneos do mesmo SHA: só um entra", async () => {
    const results = await Promise.allSettled([
      appendEntry(file, valid),
      appendEntry(file, valid),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await readLedger(file)).toHaveLength(1);
  });

  it("ledger sem newline final não concatena objetos", async () => {
    await writeFile(file, JSON.stringify(validateEntry(valid)));
    await appendEntry(file, { ...valid, sha: "b".repeat(40), pr: 615 });
    expect((await readLedger(file)).map((e) => e.pr)).toEqual([614, 615]);
  });
});

describe("parseArgs", () => {
  it("monta entrada a partir das flags da CLI", () => {
    const opts = parseArgs([
      "--sha", SHA,
      "--pr", "614",
      "--reviewer", "agy",
      "--verdict", "approved",
      "--reason", "gate ok",
      "--blockers", "0",
      "--check", "ci:success",
      "--check", "e2e:success",
    ]);
    expect(validateEntry(opts).checks).toHaveLength(2);
  });

  it("flag desconhecida e --check malformado falham", () => {
    expect(() => parseArgs(["--nope"])).toThrow(/desconhecida/);
    expect(() => parseArgs(["--check", "ci"])).toThrow(/nome:conclusao/);
    expect(() => parseArgs(["--reviewer", "--verify"])).toThrow(/exige um valor/);
    expect(() => parseArgs(["--blockers", ""])).toThrow(/inteiro/);
  });
});
