#!/usr/bin/env node
// Ledger append-only de merges em `dev` (issue #614, MAMI).
//
// Registra cada merge autônomo em dev como uma linha JSON (JSONL):
// SHA, PR, checks, revisor, veredito, bloqueantes, motivo e timestamp.
// É telemetria local/documental: não é workflow, não usa secrets e não
// autoriza merge nenhum — quem autoriza é o gate (CI verde + revisão
// cruzada com 0 bloqueantes). O ledger só recusa registrar como
// "approved" qualquer entrada que não prove esse gate (fail-closed):
// ausência de checks, check pendente/falho, sem revisor, sem motivo ou
// com bloqueantes > 0 nunca vira aprovação registrada.
//
// Uso: ver docs/mami/merge-ledger.md
import { appendFile, mkdir, open, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const VERDICTS = ["approved", "rejected", "blocked"];
export const DEFAULT_LEDGER_PATH = "docs/mami/merge-ledger.jsonl";

const SHA_RE = /^[0-9a-f]{40}$/i;

function fail(message) {
  throw new Error(`merge-ledger: ${message}`);
}

function requireNonEmptyString(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    fail(`campo obrigatório ausente ou vazio: ${field}`);
  }
  return value.trim();
}

function isValidIsoTimestamp(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi, sec] = m.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return (
    date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d && h < 24 && mi < 60 && sec < 60 &&
    !Number.isNaN(Date.parse(value))
  );
}

/**
 * Normaliza e valida uma entrada. Lança erro (fail-closed) em qualquer
 * dúvida: entrada inválida nunca é registrada, e "approved" exige
 * checks completos e verdes, revisor, motivo e 0 bloqueantes.
 */
export function validateEntry(input, now = new Date(), opts = {}) {
  if (input == null || typeof input !== "object" || Array.isArray(input)) {
    fail("entrada deve ser um objeto");
  }

  const sha = requireNonEmptyString(input.sha, "sha").toLowerCase();
  if (!SHA_RE.test(sha)) fail("sha deve ter 40 caracteres hexadecimais");

  const pr = input.pr;
  if (!Number.isInteger(pr) || pr <= 0) fail("pr deve ser inteiro positivo");

  const reviewer = requireNonEmptyString(input.reviewer, "reviewer");
  const reason = requireNonEmptyString(input.reason, "reason");

  const verdict = requireNonEmptyString(input.verdict, "verdict");
  if (!VERDICTS.includes(verdict)) {
    fail(`verdict deve ser um de: ${VERDICTS.join(", ")}`);
  }

  // blockers é evidência obrigatória: ausente nunca vira 0 (fail-closed).
  const blockers = input.blockers;
  if (!Number.isInteger(blockers) || blockers < 0) {
    fail("blockers obrigatório, inteiro >= 0 (ausente não vira zero)");
  }

  if (!Array.isArray(input.checks) || input.checks.length === 0) {
    fail("checks ausentes: sem checks completos não há registro (fail-closed)");
  }
  const checks = [];
  for (let i = 0; i < input.checks.length; i++) {
    const check = input.checks[i]; // índice explícito: buraco em array esparso falha
    if (check == null || typeof check !== "object" || Array.isArray(check)) {
      fail(`checks[${i}] deve ser objeto {name, conclusion}`);
    }
    checks.push({
      name: requireNonEmptyString(check.name, `checks[${i}].name`),
      conclusion: requireNonEmptyString(
        check.conclusion,
        `checks[${i}].conclusion`,
      ).toLowerCase(),
    });
  }
  const names = new Set(checks.map((c) => c.name));
  if (names.size !== checks.length) fail("checks com nome duplicado");

  if (input.timestamp == null && opts.requireTimestamp) {
    fail("timestamp obrigatório em entrada já registrada");
  }
  const timestamp =
    input.timestamp == null
      ? now.toISOString()
      : requireNonEmptyString(input.timestamp, "timestamp");
  if (!isValidIsoTimestamp(timestamp)) {
    fail("timestamp deve ser ISO 8601 completo e uma data real");
  }

  if (verdict === "approved") {
    const notGreen = checks.filter((c) => c.conclusion !== "success");
    if (notGreen.length > 0) {
      fail(
        `veredito approved recusado: checks não verdes: ${notGreen
          .map((c) => `${c.name}=${c.conclusion}`)
          .join(", ")}`,
      );
    }
    for (const required of opts.requiredChecks ?? []) {
      if (!names.has(required)) {
        fail(`veredito approved recusado: check exigido ausente: ${required}`);
      }
    }
    if (blockers > 0) {
      fail(`veredito approved recusado: ${blockers} bloqueante(s) aberto(s)`);
    }
  }

  return { sha, pr, checks, reviewer, verdict, blockers, reason, timestamp };
}

/** Lê o ledger (JSONL). Arquivo inexistente = ledger vazio. Linha
 * corrompida ou entrada inválida = erro (fail-closed, nunca ignora). */
export async function readLedger(filePath) {
  let raw;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (err) {
    if (err != null && err.code === "ENOENT") return [];
    throw err;
  }
  const entries = [];
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "") continue;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      fail(`linha ${i + 1} do ledger não é JSON válido; recusando operar`);
    }
    try {
      entries.push(validateEntry(parsed, new Date(), { requireTimestamp: true }));
    } catch (err) {
      fail(`linha ${i + 1} do ledger inválida: ${err.message}`);
    }
  }
  return entries;
}

/**
 * Acrescenta uma entrada validada ao fim do ledger (append-only:
 * nunca reescreve nem apaga linhas existentes). Recusa SHA já
 * registrado para o merge não contar duas vezes no critério do piloto.
 */
export async function appendEntry(filePath, input, now = new Date(), opts = {}) {
  const entry = validateEntry(input, now, opts);
  await mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
  // Lock exclusivo por arquivo: leitura+dedupe+append são uma seção
  // crítica; dois processos não registram o mesmo SHA nem intercalam.
  const lockPath = `${filePath}.lock`;
  let lock;
  for (let attempt = 0; attempt < 100 && lock == null; attempt++) {
    try {
      lock = await open(lockPath, "wx");
    } catch (err) {
      if (err == null || err.code !== "EEXIST") throw err;
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  if (lock == null) fail(`ledger ocupado (lock ${lockPath}); tente de novo`);
  try {
    const existing = await readLedger(filePath);
    const seen = new Set();
    for (const e of existing) {
      if (seen.has(e.sha)) {
        fail(`ledger já contém SHA duplicado ${e.sha}; recusando operar`);
      }
      seen.add(e.sha);
    }
    if (seen.has(entry.sha)) {
      fail(`sha ${entry.sha} já registrado no ledger; duplicado recusado`);
    }
    let prefix = "";
    try {
      const raw = await readFile(filePath, "utf8");
      if (raw !== "" && !raw.endsWith("\n")) prefix = "\n";
    } catch (err) {
      if (err == null || err.code !== "ENOENT") throw err;
    }
    await appendFile(filePath, `${prefix}${JSON.stringify(entry)}\n`, {
      encoding: "utf8",
      flag: "a",
    });
    return entry;
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}

/** Resumo de verificação: total, aprovados e SHAs duplicados. */
export async function verifyLedger(filePath, opts = {}) {
  const entries = await readLedger(filePath);
  const incomplete = entries
    .filter((e) => e.verdict === "approved")
    .filter((e) =>
      (opts.requiredChecks ?? []).some(
        (name) => !e.checks.some((c) => c.name === name),
      ),
    )
    .map((e) => e.sha);
  const seen = new Set();
  const duplicates = [];
  for (const e of entries) {
    if (seen.has(e.sha)) duplicates.push(e.sha);
    seen.add(e.sha);
  }
  return {
    total: entries.length,
    approved: entries.filter((e) => e.verdict === "approved").length,
    duplicates,
    incomplete,
    ok: duplicates.length === 0 && incomplete.length === 0,
  };
}

function parseCount(raw, flag) {
  if (!/^\d+$/.test(raw)) fail(`${flag} espera inteiro >= 0, recebido: ${raw}`);
  return Number(raw);
}

export function parseArgs(argv) {
  const opts = { checks: [], requiredChecks: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (value == null || value.startsWith("--")) {
        fail(`flag ${arg} exige um valor (não outra flag)`);
      }
      return value;
    };
    switch (arg) {
      case "--sha": opts.sha = next(); break;
      case "--pr": opts.pr = parseCount(next(), "--pr"); break;
      case "--reviewer": opts.reviewer = next(); break;
      case "--verdict": opts.verdict = next(); break;
      case "--reason": opts.reason = next(); break;
      case "--blockers": opts.blockers = parseCount(next(), "--blockers"); break;
      case "--timestamp": opts.timestamp = next(); break;
      case "--file": opts.file = next(); break;
      case "--verify": opts.verify = true; break;
      case "--require-check": opts.requiredChecks.push(next()); break;
      case "--check": {
        const raw = next();
        const idx = raw.lastIndexOf(":");
        if (idx <= 0) fail(`--check espera nome:conclusao, recebido: ${raw}`);
        opts.checks.push({
          name: raw.slice(0, idx),
          conclusion: raw.slice(idx + 1),
        });
        break;
      }
      default:
        fail(`flag desconhecida: ${arg}`);
    }
  }
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);
  const file = opts.file ?? DEFAULT_LEDGER_PATH;
  if (opts.verify) {
    const summary = await verifyLedger(file, { requiredChecks: opts.requiredChecks });
    console.log(JSON.stringify(summary));
    if (!summary.ok) process.exitCode = 2;
    return;
  }
  const entry = await appendEntry(file, opts, new Date(), { requiredChecks: opts.requiredChecks });
  console.log(JSON.stringify(entry));
}

const isMain =
  process.argv[1] != null &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 2;
  });
}
