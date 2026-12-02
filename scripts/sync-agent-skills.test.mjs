import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { diffSkills, runCli, syncSkills } from "./sync-agent-skills.mjs";

function writeFiles(baseDir, entries) {
  for (const [rel, content] of Object.entries(entries)) {
    const full = path.join(baseDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
}

describe("sync-agent-skills", () => {
  let tmpDir;
  let sourceDir;
  let targetDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-agent-skills-"));
    sourceDir = path.join(tmpDir, ".agents", "skills");
    targetDir = path.join(tmpDir, ".claude", "skills");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe("diffSkills", () => {
    it("retorna in-sync quando árvore e conteúdos são idênticos (incluindo subdiretórios)", () => {
      const tree = {
        "triagem-de-issues/SKILL.md": "# Triagem\n0. Checar decisoes.md\n",
        "next-performance-guide/chapters/ch01.md": "# Cap 1\n",
      };
      writeFiles(sourceDir, tree);
      writeFiles(targetDir, tree);

      expect(diffSkills(sourceDir, targetDir)).toEqual({
        status: "in-sync",
        inSync: true,
        missing: [],
        modified: [],
        extra: [],
      });
    });

    it("detecta arquivos faltando, modificados e órfãos em diretórios reais", () => {
      writeFiles(sourceDir, {
        "alpha/SKILL.md": "novo conteudo",
        "triagem-de-issues/SKILL.md": "passo 0 e passo 4",
      });
      writeFiles(targetDir, {
        "triagem-de-issues/SKILL.md": "versao antiga sem passo 0",
        "obsoleta/SKILL.md": "nao existe mais na origem",
      });

      expect(diffSkills(sourceDir, targetDir)).toEqual({
        status: "out-of-sync",
        inSync: false,
        missing: ["alpha/SKILL.md"],
        modified: ["triagem-de-issues/SKILL.md"],
        extra: ["obsoleta/SKILL.md"],
      });
    });

    it("reporta missing-target com lista ordenada quando destino não existe", () => {
      writeFiles(sourceDir, {
        "z-skill/SKILL.md": "z",
        "a-skill/SKILL.md": "a",
      });

      expect(diffSkills(sourceDir, targetDir)).toEqual({
        status: "missing-target",
        inSync: false,
        missing: ["a-skill/SKILL.md", "z-skill/SKILL.md"],
        modified: [],
        extra: [],
      });
    });

    it("reporta missing-source quando .agents/skills não existe", () => {
      expect(diffSkills(sourceDir, targetDir)).toEqual({
        status: "missing-source",
        inSync: false,
        missing: [],
        modified: [],
        extra: [],
      });
    });

    it("reconhece symlink válido apontando para sourceDir como sincronizado", () => {
      writeFiles(sourceDir, { "seo/SKILL.md": "# SEO" });
      fs.mkdirSync(path.dirname(targetDir), { recursive: true });
      fs.symlinkSync(sourceDir, targetDir, "junction");

      expect(diffSkills(sourceDir, targetDir)).toEqual({
        status: "symlink",
        inSync: true,
        missing: [],
        modified: [],
        extra: [],
      });
    });

    it("rejeita symlink apontando para outro diretório ou quebrado", () => {
      const otherDir = path.join(tmpDir, "outro-lugar");
      writeFiles(sourceDir, { "seo/SKILL.md": "# SEO" });
      fs.mkdirSync(otherDir, { recursive: true });
      fs.mkdirSync(path.dirname(targetDir), { recursive: true });
      fs.symlinkSync(otherDir, targetDir, "junction");

      expect(diffSkills(sourceDir, targetDir).status).toBe("invalid-symlink");
      expect(diffSkills(sourceDir, targetDir).inSync).toBe(false);

      fs.rmSync(otherDir, { recursive: true, force: true });
      expect(diffSkills(sourceDir, targetDir).status).toBe("invalid-symlink");
      expect(diffSkills(sourceDir, targetDir).inSync).toBe(false);
    });

    it("rejeita destino que é arquivo comum em vez de diretório", () => {
      writeFiles(sourceDir, { "seo/SKILL.md": "# SEO" });
      fs.mkdirSync(path.dirname(targetDir), { recursive: true });
      fs.writeFileSync(targetDir, "nao sou pasta", "utf8");

      expect(diffSkills(sourceDir, targetDir)).toEqual({
        status: "invalid-target",
        inSync: false,
        missing: [],
        modified: [],
        extra: [],
      });
    });
  });

  describe("syncSkills", () => {
    it("em modo check não altera arquivos divergentes", () => {
      writeFiles(sourceDir, { "triagem-de-issues/SKILL.md": "atualizado" });
      writeFiles(targetDir, { "triagem-de-issues/SKILL.md": "antigo" });

      const result = syncSkills(sourceDir, targetDir, { check: true });
      expect(result.inSync).toBe(false);
      expect(result.synced).toBe(false);
      expect(fs.readFileSync(path.join(targetDir, "triagem-de-issues/SKILL.md"), "utf8")).toBe("antigo");
    });

    it("sincroniza faltantes, atualiza modificados, remove órfãos e limpa pastas vazias", () => {
      writeFiles(sourceDir, {
        "nova/SKILL.md": "conteudo novo",
        "triagem-de-issues/SKILL.md": "conteudo atualizado",
      });
      writeFiles(targetDir, {
        "triagem-de-issues/SKILL.md": "conteudo velho",
        "orfa/sub/SKILL.md": "remover",
      });

      const first = syncSkills(sourceDir, targetDir);
      expect(first.status).toBe("in-sync");
      expect(first.synced).toBe(true);
      expect(first.inSync).toBe(true);
      expect(fs.readFileSync(path.join(targetDir, "nova/SKILL.md"), "utf8")).toBe("conteudo novo");
      expect(fs.readFileSync(path.join(targetDir, "triagem-de-issues/SKILL.md"), "utf8")).toBe(
        "conteudo atualizado",
      );
      expect(fs.existsSync(path.join(targetDir, "orfa"))).toBe(false);
      expect(diffSkills(sourceDir, targetDir).inSync).toBe(true);

      const second = syncSkills(sourceDir, targetDir);
      expect(second.synced).toBe(false);
      expect(second.inSync).toBe(true);
    });

    it("cria o diretório de destino do zero quando ausente", () => {
      writeFiles(sourceDir, { "seo/SKILL.md": "# SEO" });

      const result = syncSkills(sourceDir, targetDir);
      expect(result.synced).toBe(true);
      expect(result.missing).toEqual(["seo/SKILL.md"]);
      expect(diffSkills(sourceDir, targetDir).inSync).toBe(true);
    });

    it("não sobrescreve destino inválido (arquivo ou symlink incorreto)", () => {
      writeFiles(sourceDir, { "seo/SKILL.md": "# SEO" });
      fs.mkdirSync(path.dirname(targetDir), { recursive: true });
      fs.writeFileSync(targetDir, "preservar", "utf8");

      const result = syncSkills(sourceDir, targetDir);
      expect(result.status).toBe("invalid-target");
      expect(result.synced).toBe(false);
      expect(result.inSync).toBe(false);
      expect(fs.readFileSync(targetDir, "utf8")).toBe("preservar");
    });
  });

  describe("runCli", () => {
    it("retorna código 1 em --check quando há divergência e 0 após sincronizar", () => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});

      writeFiles(sourceDir, { "triagem-de-issues/SKILL.md": "v2" });
      writeFiles(targetDir, { "triagem-de-issues/SKILL.md": "v1" });

      expect(runCli(["--check"], tmpDir)).toBe(1);
      expect(runCli([], tmpDir)).toBe(0);
      expect(runCli(["--check"], tmpDir)).toBe(0);
    });

    it("retorna código 1 para destino inválido mesmo sem --check", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      writeFiles(sourceDir, { "seo/SKILL.md": "# SEO" });
      fs.mkdirSync(path.dirname(targetDir), { recursive: true });
      fs.writeFileSync(targetDir, "arquivo", "utf8");

      expect(runCli([], tmpDir)).toBe(1);
    });
  });

  describe("integridade do repositório", () => {
    it(".claude/skills espelha exatamente .agents/skills", () => {
      const repoRoot = process.cwd();
      const diff = diffSkills(
        path.join(repoRoot, ".agents", "skills"),
        path.join(repoRoot, ".claude", "skills"),
      );
      expect(diff).toEqual({
        status: expect.stringMatching(/^(in-sync|symlink)$/),
        inSync: true,
        missing: [],
        modified: [],
        extra: [],
      });
    });
  });
});
