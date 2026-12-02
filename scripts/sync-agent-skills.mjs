import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function collectFiles(rootDir, currentDir = rootDir, files = new Map()) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    const stat = entry.isSymbolicLink() ? fs.statSync(full) : entry;
    if (stat.isDirectory()) collectFiles(rootDir, full, files);
    else if (stat.isFile()) {
      files.set(path.relative(rootDir, full).split(path.sep).join("/"), fs.readFileSync(full));
    }
  }
  return files;
}

export function diffSkills(sourceDir, targetDir) {
  const empty = { missing: [], modified: [], extra: [] };
  if (!fs.existsSync(sourceDir)) return { status: "missing-source", inSync: false, ...empty };

  let targetStat = null;
  try {
    targetStat = fs.lstatSync(targetDir);
  } catch {
    targetStat = null;
  }

  if (targetStat === null) {
    return { status: "missing-target", inSync: false, ...empty, missing: [...collectFiles(sourceDir).keys()].sort() };
  }
  if (targetStat.isSymbolicLink()) {
    try {
      const ok = fs.realpathSync(targetDir) === fs.realpathSync(sourceDir);
      return { status: ok ? "symlink" : "invalid-symlink", inSync: ok, ...empty };
    } catch {
      return { status: "invalid-symlink", inSync: false, ...empty };
    }
  }
  if (!targetStat.isDirectory()) return { status: "invalid-target", inSync: false, ...empty };

  const src = collectFiles(sourceDir);
  const dst = collectFiles(targetDir);
  const missing = [];
  const modified = [];
  const extra = [];

  for (const [rel, srcBuf] of src) {
    const dstBuf = dst.get(rel);
    if (dstBuf === undefined) missing.push(rel);
    else if (Buffer.compare(srcBuf, dstBuf) !== 0) modified.push(rel);
  }
  for (const rel of dst.keys()) {
    if (!src.has(rel)) extra.push(rel);
  }

  missing.sort();
  modified.sort();
  extra.sort();
  const inSync = missing.length === 0 && modified.length === 0 && extra.length === 0;
  return { status: inSync ? "in-sync" : "out-of-sync", inSync, missing, modified, extra };
}

function removeEmptyDirs(dir, rootDir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirs(path.join(dir, entry.name), rootDir);
  }
  if (dir !== rootDir && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

export function syncSkills(sourceDir, targetDir, options = {}) {
  const check = options.check === true;
  const diff = diffSkills(sourceDir, targetDir);
  if (check || diff.inSync || ["missing-source", "invalid-symlink", "invalid-target"].includes(diff.status)) {
    return { ...diff, synced: false };
  }

  fs.mkdirSync(targetDir, { recursive: true });
  for (const rel of diff.extra) fs.rmSync(path.join(targetDir, rel), { force: true });
  for (const rel of [...diff.missing, ...diff.modified]) {
    const dst = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (fs.existsSync(dst) && fs.lstatSync(dst).isDirectory()) fs.rmSync(dst, { recursive: true, force: true });
    fs.copyFileSync(path.join(sourceDir, rel), dst);
  }
  removeEmptyDirs(targetDir, targetDir);
  return { ...diff, status: "in-sync", inSync: true, synced: true };
}

export function runCli(argv = [], rootDir = process.cwd()) {
  const check = argv.includes("--check");
  const result = syncSkills(path.join(rootDir, ".agents", "skills"), path.join(rootDir, ".claude", "skills"), { check });

  if (result.status === "missing-source") {
    console.error("[Sync Skills] Pasta .agents/skills não encontrada.");
    return check ? 1 : 0;
  }
  if (result.status === "invalid-symlink" || result.status === "invalid-target") {
    console.error(`[Sync Skills] Destino .claude/skills inválido (${result.status}).`);
    return 1;
  }
  if (check) {
    if (result.inSync) {
      console.log("[Sync Skills] .claude/skills está sincronizado com .agents/skills.");
      return 0;
    }
    console.error("[Sync Skills] Divergência entre .agents/skills e .claude/skills:");
    for (const rel of result.missing) console.error(`  + faltando: ${rel}`);
    for (const rel of result.modified) console.error(`  ~ divergente: ${rel}`);
    for (const rel of result.extra) console.error(`  - órfão: ${rel}`);
    console.error("Rode: node scripts/sync-agent-skills.mjs");
    return 1;
  }
  if (result.status === "symlink") {
    console.log("[Sync Skills] Symlink ativo em .claude/skills apontando para .agents/skills.");
  } else if (!result.synced) {
    console.log("[Sync Skills] .claude/skills já está sincronizado com .agents/skills.");
  } else {
    console.log(
      `[Sync Skills] Sincronização concluída (${result.missing.length} copiados, ${result.modified.length} atualizados, ${result.extra.length} removidos).`,
    );
  }
  return 0;
}

if (typeof process.argv[1] === "string" && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(runCli(process.argv.slice(2), process.cwd()));
}
