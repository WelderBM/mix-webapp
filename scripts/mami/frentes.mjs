#!/usr/bin/env node
// Registro de frentes MAMI: worktree isolado por agente/frente (#671).
//
// Complementa o que já existe sem duplicar:
// - scripts/wt-new.mjs cria o worktree (e já barra a mesma branch em
//   dois worktrees); scripts/wt-clean.mjs remove worktree mergeado com
//   5 guardas. Nenhum dos dois sabe QUEM está em qual worktree, com
//   quais arquivos-alvo — é esse o delta aqui.
// - A reserva na issue (AGENTS.md §7) continua sendo o registro humano;
//   este registro é a versão verificável por máquina, compartilhada
//   entre worktrees (por padrão fica no git-common-dir, fora do repo,
//   então registrar uma frente não gera commit nem conflito).
//
// Antes de começar, a frente se registra (agente, branch, worktree,
// arquivos-alvo). Registro que colide com frente ativa — mesma branch,
// mesmo worktree ou arquivo-alvo sobreposto — é recusado na hora, não
// no conflito de merge. Antes do push, `check` confere os arquivos
// alterados contra o registro: tocar alvo de outra frente, ou arquivo
// fora do próprio escopo declarado, falha fechado.
//
// Ao mergear ou abandonar, a frente é arquivada no registro (nunca
// apagada). Limpeza de worktree continua sendo do wt-clean.mjs;
// cleanupDecision só diz, fail-closed, se é seguro limpar: frente
// abandonada/não mergeada NUNCA é elegível (trabalho não mergeado se
// preserva).
//
// Não é workflow, não usa secrets e não autoriza merge nenhum.
import { execFileSync } from "node:child_process";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const STATUSES = ["active", "merged", "abandoned"];
const PROTECTED_BRANCHES = ["dev", "master", "main"];
const SHA_RE = /^[0-9a-f]{40}$/i;
const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

function fail(message) {
  throw new Error(`frentes: ${message}`);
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

/** Normaliza um arquivo-alvo: caminho relativo ao repo, sem escape. */
export function normalizeTarget(value) {
  const raw = requireNonEmptyString(value, "target").replace(/\\/g, "/");
  if (raw.startsWith("/") || /^[A-Za-z]:\//.test(raw)) {
    fail(`target deve ser relativo ao repo: ${value}`);
  }
  const parts = raw.split("/").filter((p) => p !== "" && p !== ".");
  if (parts.length === 0) fail(`target vazio: ${value}`);
  if (parts.includes("..")) fail(`target não pode sair do repo: ${value}`);
  return parts.join("/");
}

/**
 * Dois alvos se sobrepõem se são o mesmo caminho ou um é diretório
 * ancestral do outro (fronteira de segmento: "src/a.ts" não colide
 * com "src/a.ts.bak", mas colide com "src" e com "src/a.ts/x").
 */
export function targetsOverlap(a, b) {
  const x = normalizeTarget(a);
  const y = normalizeTarget(b);
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

function normalizeWorktree(value) {
  const wt = requireNonEmptyString(value, "worktree").replace(/\\/g, "/");
  if (!wt.startsWith("/") && !/^[A-Za-z]:\//.test(wt)) {
    fail(`worktree deve ser caminho absoluto: ${value}`);
  }
  return wt.replace(/\/+$/, "");
}

export function validateEntry(input, now = new Date()) {
  if (input == null || typeof input !== "object" || Array.isArray(input)) {
    fail("entrada deve ser um objeto");
  }
  const agent = requireNonEmptyString(input.agent, "agent");
  const branch = requireNonEmptyString(input.branch, "branch");
  if (!BRANCH_RE.test(branch) || branch.includes("..")) {
    fail(`branch inválida: ${branch}`);
  }
  if (PROTECTED_BRANCHES.includes(branch)) {
    fail(`frente não escreve direto em ${branch}; crie uma branch da fatia`);
  }
  const worktree = normalizeWorktree(input.worktree);

  let issue = null;
  if (input.issue != null) {
    if (!Number.isInteger(input.issue) || input.issue <= 0) {
      fail("issue deve ser inteiro positivo");
    }
    issue = input.issue;
  }

  if (!Array.isArray(input.targets) || input.targets.length === 0) {
    fail("targets ausentes: declare os arquivos-alvo antes de começar");
  }
  const targets = [];
  for (let i = 0; i < input.targets.length; i++) {
    // índice explícito: buraco em array esparso falha fechado
    targets.push(normalizeTarget(input.targets[i]));
  }
  if (new Set(targets).size !== targets.length) fail("targets duplicados");

  const status = input.status == null ? "active" : requireNonEmptyString(input.status, "status");
  if (!STATUSES.includes(status)) fail(`status deve ser um de: ${STATUSES.join(", ")}`);

  const startedAt = input.startedAt == null
    ? now.toISOString()
    : requireNonEmptyString(input.startedAt, "startedAt");
  if (!isValidIsoTimestamp(startedAt)) fail("startedAt deve ser ISO 8601 completo e uma data real");

  const entry = { agent, issue, branch, worktree, targets, status, startedAt };
  if (status !== "active") {
    const closedAt = requireNonEmptyString(input.closedAt, "closedAt");
    if (!isValidIsoTimestamp(closedAt)) fail("closedAt deve ser ISO 8601 completo e uma data real");
    entry.closedAt = closedAt;
    if (input.closeReason != null) {
      entry.closeReason = requireNonEmptyString(input.closeReason, "closeReason");
    }
    if (status === "merged") {
      const mergedSha = requireNonEmptyString(input.mergedSha, "mergedSha").toLowerCase();
      if (!SHA_RE.test(mergedSha)) fail("mergedSha deve ter 40 caracteres hexadecimais");
      entry.mergedSha = mergedSha;
    }
    if (status === "abandoned" && entry.closeReason == null) {
      fail("frente abandonada exige closeReason (por que parou, onde ficou o trabalho)");
    }
  }
  return entry;
}

/** Colisões entre frentes ATIVAS: branch, worktree ou alvo sobreposto. */
export function findCollisions(entries) {
  const active = entries.filter((e) => e.status === "active");
  const collisions = [];
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      const reasons = [];
      if (a.branch === b.branch) reasons.push(`mesma branch ${a.branch}`);
      if (a.worktree === b.worktree) reasons.push(`mesmo worktree ${a.worktree}`);
      for (const ta of a.targets) {
        for (const tb of b.targets) {
          if (targetsOverlap(ta, tb)) reasons.push(`alvo sobreposto: ${ta} × ${tb}`);
        }
      }
      if (reasons.length > 0) {
        collisions.push({ a: a.branch, b: b.branch, reasons });
      }
    }
  }
  return collisions;
}

/**
 * Registra uma frente nova. Recusa (fail-closed) qualquer colisão com
 * frente ativa — é a detecção antes do trabalho, não no merge.
 * Devolve um registro novo; não muta o recebido.
 */
export function registerEntry(registry, input, now = new Date()) {
  const entry = validateEntry({ ...input, status: "active" }, now);
  const collisions = findCollisions([...registry.entries, entry])
    .filter((c) => c.a === entry.branch || c.b === entry.branch);
  if (collisions.length > 0) {
    const detail = collisions
      .map((c) => `${c.a} × ${c.b}: ${c.reasons.join("; ")}`)
      .join(" | ");
    fail(`colisão com frente ativa, registro recusado: ${detail}`);
  }
  return { version: 1, entries: [...registry.entries, entry] };
}

/**
 * Arquiva a frente ativa da branch como merged/abandoned. A entrada
 * fica no registro (histórico auditável); nada é apagado aqui.
 */
export function closeEntry(registry, branch, outcome, now = new Date()) {
  const idx = registry.entries.findIndex(
    (e) => e.branch === branch && e.status === "active",
  );
  if (idx === -1) fail(`nenhuma frente ativa na branch ${branch}`);
  const closed = validateEntry({
    ...registry.entries[idx],
    status: outcome?.status,
    closedAt: now.toISOString(),
    closeReason: outcome?.reason,
    mergedSha: outcome?.mergedSha,
  }, now);
  const entries = [...registry.entries];
  entries[idx] = closed;
  return { version: 1, entries };
}

/**
 * Prova de não-colisão antes do push: cada arquivo alterado precisa
 * estar dentro dos alvos declarados da própria frente e fora dos
 * alvos de qualquer outra frente ativa. Frente não registrada falha.
 */
export function checkChangedFiles(entries, branch, changedFiles) {
  const own = entries.find((e) => e.branch === branch && e.status === "active");
  if (!own) {
    return { ok: false, violations: [`frente não registrada (ou já arquivada): ${branch}`] };
  }
  if (!Array.isArray(changedFiles)) fail("changedFiles deve ser uma lista");
  const others = entries.filter((e) => e.status === "active" && e.branch !== branch);
  const violations = [];
  for (let i = 0; i < changedFiles.length; i++) {
    const file = normalizeTarget(changedFiles[i]);
    if (!own.targets.some((t) => targetsOverlap(t, file))) {
      violations.push(`${file}: fora dos alvos declarados de ${branch} (${own.targets.join(", ")})`);
    }
    for (const other of others) {
      for (const t of other.targets) {
        if (targetsOverlap(t, file)) {
          violations.push(`${file}: alvo de outra frente ativa (${other.branch}, agente ${other.agent})`);
        }
      }
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * Elegibilidade de limpeza do worktree, fail-closed. Só frente
 * mergeada, limpa, sem PR aberto e fora da keep-list é elegível —
 * e quem remove continua sendo scripts/wt-clean.mjs. Abandonada ou
 * não mergeada nunca é elegível: trabalho não mergeado se preserva.
 * Fato desconhecido (undefined) conta como impedimento.
 */
export function cleanupDecision(entry, facts = {}) {
  const reasons = [];
  if (entry.status === "abandoned") {
    reasons.push("frente abandonada: trabalho não mergeado é preservado, nunca limpo automaticamente");
  } else if (entry.status !== "merged") {
    reasons.push(`frente ${entry.status}: ainda não mergeada`);
  }
  if (facts.workingTreeClean !== true) reasons.push("working tree sujo ou não verificado");
  if (facts.mergedIntoDev !== true) reasons.push("branch não confirmada como mergeada em dev");
  if (facts.openPr !== false) reasons.push("PR aberto ou não verificado");
  if (facts.keepListed !== false) reasons.push("branch na keep-list ou não verificado");
  return { eligible: reasons.length === 0, reasons };
}

/** Fração de isolamento para painel/ledger: frentes ativas sem colisão / ativas. */
export function summarize(entries) {
  const active = entries.filter((e) => e.status === "active");
  const collisions = findCollisions(entries);
  const colliding = new Set(collisions.flatMap((c) => [c.a, c.b]));
  const isolated = active.filter((e) => !colliding.has(e.branch)).length;
  return {
    active: active.length,
    isolated,
    fraction: `${isolated}/${active.length}`,
    collisions,
    merged: entries.filter((e) => e.status === "merged").length,
    abandoned: entries.filter((e) => e.status === "abandoned").length,
  };
}

// ── Persistência ──────────────────────────────────────────────────────

/** Lê o registro. Inexistente = vazio. Corrompido/inválido = erro. */
export async function readRegistry(filePath) {
  let raw;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (err) {
    if (err != null && err.code === "ENOENT") return { version: 1, entries: [] };
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail(`registro ${filePath} não é JSON válido; recusando operar`);
  }
  if (parsed == null || typeof parsed !== "object" || !Array.isArray(parsed.entries)) {
    fail(`registro ${filePath} sem lista de entries; recusando operar`);
  }
  return { version: 1, entries: parsed.entries.map((e) => validateEntry(e)) };
}

/**
 * Aplica `mutate(registry) -> novoRegistro` sob lock exclusivo e grava
 * atomicamente (tmp + rename): duas frentes registrando ao mesmo tempo
 * não intercalam nem perdem a entrada uma da outra.
 */
export async function updateRegistry(filePath, mutate) {
  await mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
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
  if (lock == null) fail(`registro ocupado (lock ${lockPath}); tente de novo`);
  try {
    const next = mutate(await readRegistry(filePath));
    const tmpPath = `${filePath}.tmp-${process.pid}`;
    await writeFile(tmpPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    await rename(tmpPath, filePath);
    return next;
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}

/**
 * Padrão compartilhado entre worktrees: o git-common-dir é o mesmo
 * para todos os worktrees do repo e fica fora da árvore commitada.
 */
export function defaultRegistryPath(cwd = process.cwd()) {
  try {
    const common = execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd, encoding: "utf8" },
    ).trim();
    if (common) return path.join(common, "mami-frentes.json");
  } catch {
    // fora de um repo: cai no caminho local abaixo
  }
  return path.join(cwd, ".mami", "frentes.json");
}

// ── CLI ───────────────────────────────────────────────────────────────

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = { command, targets: [], changed: [] };
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = rest[i + 1];
    const take = () => {
      if (value == null || value.startsWith("--")) fail(`${flag} exige um valor`);
      i++;
      return value;
    };
    switch (flag) {
      case "--file": opts.file = take(); break;
      case "--agent": opts.agent = take(); break;
      case "--branch": opts.branch = take(); break;
      case "--worktree": opts.worktree = take(); break;
      case "--issue": opts.issue = Number(take()); break;
      case "--target": opts.targets.push(take()); break;
      case "--changed": opts.changed.push(take()); break;
      case "--status": opts.status = take(); break;
      case "--reason": opts.reason = take(); break;
      case "--merged-sha": opts.mergedSha = take(); break;
      default: fail(`argumento desconhecido: ${flag}`);
    }
  }
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);
  const file = opts.file ?? process.env.MAMI_FRENTES_FILE ?? defaultRegistryPath();
  switch (opts.command) {
    case "register": {
      const registry = await updateRegistry(file, (r) => registerEntry(r, opts));
      const entry = registry.entries[registry.entries.length - 1];
      console.log(JSON.stringify({ registered: entry, summary: summarize(registry.entries) }));
      return;
    }
    case "check": {
      const registry = await readRegistry(file);
      const result = checkChangedFiles(registry.entries, requireNonEmptyString(opts.branch, "branch"), opts.changed);
      console.log(JSON.stringify(result));
      if (!result.ok) process.exitCode = 2;
      return;
    }
    case "close": {
      const registry = await updateRegistry(file, (r) =>
        closeEntry(r, requireNonEmptyString(opts.branch, "branch"), opts));
      console.log(JSON.stringify({ summary: summarize(registry.entries) }));
      return;
    }
    case "list":
    case "verify": {
      const registry = await readRegistry(file);
      const summary = summarize(registry.entries);
      console.log(JSON.stringify(
        opts.command === "list" ? { entries: registry.entries, summary } : summary,
      ));
      if (summary.collisions.length > 0) process.exitCode = 2;
      return;
    }
    default:
      fail("uso: frentes.mjs register|check|close|list|verify [--file <registro>] ... (ver docs/mami/frentes.md)");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 2;
  });
}
