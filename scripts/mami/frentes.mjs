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
import { realpathSync } from "node:fs";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const STATUSES = ["active", "merged", "abandoned"];
const PROTECTED_BRANCHES = ["dev", "master", "main"];
const SHA_RE = /^[0-9a-f]{40}$/i;
const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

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
  const resolved = path.posix.normalize(wt).replace(/\/+$/, "");
  try {
    // mesmo diretório físico via symlink/alias vira o mesmo caminho
    return realpathSync(resolved).replace(/\\/g, "/").replace(/\/+$/, "");
  } catch {
    return resolved;
  }
}

export function validateEntry(input, now = new Date()) {
  if (input == null || typeof input !== "object" || Array.isArray(input)) {
    fail("entrada deve ser um objeto");
  }
  const agent = requireNonEmptyString(input.agent, "agent");
  const branch = requireNonEmptyString(input.branch, "branch");
  if (!BRANCH_RE.test(branch) || branch.includes("..") || branch.endsWith(".lock")) {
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
  if (input.baseSha != null) {
    const baseSha = requireNonEmptyString(input.baseSha, "baseSha").toLowerCase();
    if (!SHA_RE.test(baseSha)) fail("baseSha deve ter 40 caracteres hexadecimais");
    entry.baseSha = baseSha;
  }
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
  const preexisting = findCollisions(registry.entries);
  if (preexisting.length > 0) {
    fail(`registro já inconsistente, resolva antes de registrar: ${preexisting.map((c) => `${c.a} × ${c.b}`).join(" | ")}`);
  }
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
  if (outcome?.status !== "merged" && outcome?.status !== "abandoned") {
    fail("close exige status merged ou abandoned");
  }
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
  const collisions = findCollisions(entries);
  if (collisions.length > 0) {
    return { ok: false, violations: collisions.map((c) => `registro inconsistente: ${c.a} × ${c.b}: ${c.reasons.join("; ")}`) };
  }
  const own = entries.find((e) => e.branch === branch && e.status === "active");
  if (!own) {
    return { ok: false, violations: [`frente não registrada (ou já arquivada): ${branch}`] };
  }
  if (!Array.isArray(changedFiles)) fail("changedFiles deve ser uma lista");
  if (changedFiles.length === 0) {
    return { ok: false, violations: ["nenhum arquivo alterado informado: check sem lista não prova nada"] };
  }
  const others = entries.filter((e) => e.status === "active" && e.branch !== branch);
  const violations = [];
  for (let i = 0; i < changedFiles.length; i++) {
    const file = normalizeTarget(changedFiles[i]);
    // contenção direcional: arquivo dentro do alvo; ancestral do alvo não basta
    if (!own.targets.some((t) => file === t || file.startsWith(`${t}/`))) {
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
  if (parsed != null && typeof parsed === "object" && parsed.version !== 1) {
    fail(`registro ${filePath} com version desconhecida (${parsed.version}); recusando operar`);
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
    try {
      await writeFile(tmpPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
      await rename(tmpPath, filePath);
    } catch (err) {
      await rm(tmpPath, { force: true });
      throw err;
    }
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
    // sem git-common-dir não há registro compartilhado: um caminho local
    // divergente por worktree fingiria isolamento. Fail-closed.
  }
  fail("não achei o git-common-dir (rode dentro do repo ou passe --file/MAMI_FRENTES_FILE)");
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
      case "--clean": opts.workingTreeClean = true; break;
      case "--dirty": opts.workingTreeClean = false; break;
      case "--merged-into-dev": opts.mergedIntoDev = true; break;
      case "--open-pr": opts.openPr = true; break;
      case "--no-open-pr": opts.openPr = false; break;
      case "--keep-listed": opts.keepListed = true; break;
      case "--not-keep-listed": opts.keepListed = false; break;
      default: fail(`argumento desconhecido: ${flag}`);
    }
  }
  return opts;
}

// ── Verificação contra o Git real (CLI) ───────────────────────────────
// Registro autodeclarado não basta: register/check conferem branch e
// worktree reais, senão erro operacional (branch errada declarada)
// fingiria isolamento.

function gitOut(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function verifyWorktreeBranch(worktree, branch) {
  let top, current, dirty;
  try {
    top = gitOut(["rev-parse", "--show-toplevel"], worktree);
    current = gitOut(["branch", "--show-current"], worktree);
    dirty = gitOut(["status", "--porcelain"], worktree);
  } catch {
    fail(`worktree ${worktree} não é um checkout git verificável; crie com scripts/wt-new.mjs antes de registrar`);
  }
  let topReal = top;
  try { topReal = realpathSync(top); } catch { /* mantém top */ }
  if (topReal.replace(/\\/g, "/").replace(/\/+$/, "") !== normalizeWorktree(worktree)) {
    fail(`worktree declarado ${worktree} não é a raiz do checkout (${top})`);
  }
  if (current !== branch) {
    fail(`branch declarada ${branch} difere da branch real do worktree (${current || "HEAD destacado"})`);
  }
  if (dirty !== "") {
    fail(`worktree ${worktree} está sujo ao registrar; frente nova começa limpa (trabalho alheio não se herda)`);
  }
}

function verifyCurrentBranch(branch) {
  let current;
  try {
    current = gitOut(["branch", "--show-current"], process.cwd());
  } catch {
    fail("check fora de um checkout git; rode dentro do worktree da frente");
  }
  if (current !== branch) {
    fail(`branch declarada ${branch} difere da branch atual (${current || "HEAD destacado"})`);
  }
}

/** Arquivos alterados reais: commits da fatia vs dev + working tree. */
function deriveChangedFiles() {
  const files = new Set();
  try {
    for (const f of gitOut(["diff", "--name-only", "--no-renames", "dev...HEAD"], process.cwd()).split("\n")) {
      if (f.trim()) files.add(f.trim());
    }
  } catch {
    fail("não consegui derivar alterados de dev...HEAD; passe --changed explicitamente");
  }
  // sem trim: a 1ª linha do porcelain pode começar com espaço (" M arquivo")
  const status = execFileSync("git", ["status", "--porcelain"], { cwd: process.cwd(), encoding: "utf8" });
  for (const line of status.split("\n")) {
    if (line.trim()) {
      // rename no status: as duas pontas contam (origem pode ser alvo alheio)
      for (const f of line.slice(3).trim().split(" -> ")) files.add(f.trim());
    }
  }
  return [...files];
}

function verifyMergedSha(mergedSha, branch, baseSha) {
  const gitOk = (args) => {
    try { execFileSync("git", args, { encoding: "utf8" }); return true; }
    catch { return false; }
  };
  if (!gitOk(["cat-file", "-e", `${mergedSha}^{commit}`]) ||
      !gitOk(["merge-base", "--is-ancestor", mergedSha, "dev"])) {
    fail(`mergedSha ${mergedSha} não é commit ancestral de dev neste checkout; arquivamento recusado`);
  }
  // O SHA precisa provar o merge DESTA frente, não ser um ancestral
  // qualquer de dev (ex.: o commit-base). Branch local ainda deve
  // existir no fechamento (antes do wt-clean).
  if (!gitOk(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) {
    fail(`branch ${branch} não existe localmente; feche a frente antes de apagar a branch`);
  }
  const tip = gitOut(["rev-parse", branch], process.cwd());
  if (baseSha) {
    // base registrada no início: frente sem commits próprios não mergeou nada
    const own = gitOut(["rev-list", "--count", `${baseSha}..${branch}`], process.cwd());
    if (own === "0") fail(`branch ${branch} não tem commits próprios desde a base registrada; nada prova merge`);
  } else if (mergedSha === tip) {
    fail("sem baseSha registrada, mergedSha igual ao tip não distingue merge de branch vazia");
  }
  // ancestral estrito do tip = commit anterior ao trabalho, nunca o merge
  if (mergedSha !== tip && gitOk(["merge-base", "--is-ancestor", mergedSha, branch])) {
    fail(`mergedSha ${mergedSha} é anterior aos commits de ${branch}; não prova o merge`);
  }
  const contained = gitOk(["merge-base", "--is-ancestor", branch, mergedSha]);
  let equivalent = false;
  if (!contained) {
    // git cherry ignora commits de merge da branch: alteração feita só
    // num merge interno não tem patch-id equivalente. Com merge interno,
    // só ancestralidade prova; equivalência é recusada.
    const range = baseSha ? `${baseSha}..${branch}` : `${mergedSha}..${branch}`;
    const merges = gitOut(["rev-list", "--merges", "--count", range], process.cwd());
    if (merges !== "0") {
      fail(`branch ${branch} tem commit(s) de merge e não está contida em ${mergedSha}; equivalência por patch-id não prova esse trabalho`);
    }
    // squash/rebase: equivalência por patch-id contra o SHA informado
    const cherry = gitOut(["cherry", mergedSha, branch], process.cwd());
    equivalent = cherry !== "" && cherry.split("\n").every((l) => l.startsWith("-"));
  }
  if (!contained && !equivalent) {
    fail(`commits de ${branch} não estão contidos em ${mergedSha}; frente não mergeada não se arquiva como merged`);
  }
}

async function main(argv) {
  const opts = parseArgs(argv);
  const file = opts.file ?? process.env.MAMI_FRENTES_FILE ?? defaultRegistryPath();
  switch (opts.command) {
    case "register": {
      verifyWorktreeBranch(requireNonEmptyString(opts.worktree, "worktree"), requireNonEmptyString(opts.branch, "branch"));
      try { opts.baseSha = gitOut(["merge-base", "dev", opts.branch], opts.worktree); }
      catch { opts.baseSha = gitOut(["rev-parse", "HEAD"], opts.worktree); }
      const registry = await updateRegistry(file, (r) => registerEntry(r, opts));
      const entry = registry.entries[registry.entries.length - 1];
      console.log(JSON.stringify({ registered: entry, summary: summarize(registry.entries) }));
      return;
    }
    case "check": {
      const branch = requireNonEmptyString(opts.branch, "branch");
      verifyCurrentBranch(branch);
      const registry = await readRegistry(file);
      const own = registry.entries.find((e) => e.branch === branch && e.status === "active");
      if (own) {
        const top = gitOut(["rev-parse", "--show-toplevel"], process.cwd());
        let topReal = top;
        try { topReal = realpathSync(top); } catch { /* mantém top */ }
        if (topReal.replace(/\\/g, "/").replace(/\/+$/, "") !== own.worktree) {
          fail(`check rodando em ${top}, mas a frente ${branch} foi registrada em ${own.worktree}`);
        }
      }
      // --changed soma aos derivados do git, nunca substitui: lista
      // parcial declarada não esconde alteração fora do escopo.
      const changed = [...new Set([...deriveChangedFiles(), ...opts.changed])];
      const result = checkChangedFiles(registry.entries, branch, changed);
      console.log(JSON.stringify(result));
      if (!result.ok) process.exitCode = 2;
      return;
    }
    case "close": {
      if (opts.status === "merged") {
        const branch = requireNonEmptyString(opts.branch, "branch");
        const entry = (await readRegistry(file)).entries.find((e) => e.branch === branch && e.status === "active");
        verifyMergedSha(requireNonEmptyString(opts.mergedSha, "mergedSha"), branch, entry?.baseSha);
      }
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
    case "cleanup-check": {
      const registry = await readRegistry(file);
      const branch = requireNonEmptyString(opts.branch, "branch");
      const entry = [...registry.entries].reverse().find((e) => e.branch === branch);
      if (!entry) fail(`nenhuma frente registrada na branch ${branch}`);
      const decision = cleanupDecision(entry, opts);
      console.log(JSON.stringify({ branch, status: entry.status, ...decision }));
      if (!decision.eligible) process.exitCode = 2;
      return;
    }
    default:
      fail("uso: frentes.mjs register|check|close|cleanup-check|list|verify [--file <registro>] ... (ver docs/mami/frentes.md)");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 2;
  });
}
