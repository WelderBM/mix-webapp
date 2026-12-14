import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  atualizar, auditar, bloquear, caminhos, concluir, desbloquear, despachar,
  enfileirar, ler, proxima, resumir, validarItem,
} from "./filas.mjs";

const sha = "a".repeat(40);
const agora = new Date("2026-12-14T00:00:00Z");

function montar(nome, ...refs) {
  return refs.reduce((itens, ref) => enfileirar(nome, itens, {
    ref, headSha: nome === "merges" ? sha : undefined,
  }, agora).itens, []);
}

describe("ordem e validação", () => {
  it("mantém FIFO, recusa duplicada ativa e aceita reentrada após conclusão", () => {
    const itens = montar("issues", 9, 2);
    expect(proxima(itens).ref).toBe(9);
    expect(() => enfileirar("issues", itens, { ref: 9 })).toThrow(/duplicada/);
    expect(() => despachar("issues", itens, { ref: 2 })).toThrow(/ordem/);
    const fim = concluir("issues", despachar("issues", itens).itens, { ref: 9 });
    expect(enfileirar("issues", fim.itens, { ref: 9 }).itens.map(i => i.ref)).toEqual([9, 2, 9]);
    expect(itens[0].estado).toBe("aguardando");
  });

  it("recusa ref, SHA, estado ou data inválidos", () => {
    for (const ref of [0, -1, 1.2, "1", Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => montar("issues", ref)).toThrow(/ref/);
    }
    for (const headSha of [undefined, "a", "z".repeat(40)]) {
      expect(() => enfileirar("merges", [], { ref: 1, headSha })).toThrow(/headSha/);
    }
    const [item] = montar("issues", 1);
    expect(() => validarItem("issues", { ...item, estado: "despachada" })).toThrow(/despachadoEm/);
    expect(() => validarItem("issues", { ...item, enfileiradoEm: "2026-02-30T00:00:00Z" })).toThrow(/ISO/);
  });

  it("pula e informa bloqueadas, preservando a posição ao desbloquear", () => {
    const itens = montar("issues", 1, 2, 3);
    expect(() => bloquear("issues", itens, 1, " ")).toThrow(/motivo/);
    const fila = bloquear("issues", itens, 1, "aguarda revisão").itens;
    const inicio = despachar("issues", fila);
    expect(inicio.proxima.ref).toBe(2);
    expect(inicio.bloqueadas[0].motivo).toBe("aguarda revisão");
    const liberada = desbloquear("issues", inicio.itens, 1);
    expect(concluir("issues", liberada.itens, { ref: 2 }).proxima.ref).toBe(1);
  });

  it("normaliza textos e aceita o mesmo SHA em outra caixa", () => {
    const fila = enfileirar("merges", [], {
      ref: 1, agente: " A ", branch: " feat/x ", headSha: sha.toUpperCase(),
    });
    expect(fila.item).toMatchObject({ agente: "A", branch: "feat/x", headSha: sha });
    expect(bloquear("merges", fila.itens, 1, " CI ").item.motivo).toBe("CI");
    const inicio = despachar("merges", fila.itens, { agente: " B " });
    expect(inicio.proxima.agente).toBe("B");
    expect(concluir("merges", inicio.itens, { ref: 1, headSha: sha.toUpperCase() }).filaVazia).toBe(true);
  });

  it("mantém fila aberta com outra issue despachada", () => {
    const inicio = despachar("issues", montar("issues", 1, 2));
    const fim = concluir("issues", despachar("issues", inicio.itens).itens, { ref: 1 });
    expect(fim).toMatchObject({ filaVazia: false, proxima: null, bloqueadas: [] });
    expect(resumir(fim.itens).despachada).toBe(1);
  });

  it("recusa fila vazia e conclusão sem despacho", () => {
    expect(() => despachar("issues", [])).toThrow();
    expect(() => concluir("issues", [], { ref: 1 })).toThrow();
    expect(() => concluir("issues", montar("issues", 1), { ref: 1 })).toThrow();
  });
});

describe.each(["issues", "merges"])("loop de %s", (nome) => {
  it("mantém fila aberta quando só resta uma bloqueada", () => {
    const fila = bloquear(nome, montar(nome, 1, 2), 2, "CI");
    expect(concluir(nome, despachar(nome, fila.itens).itens, { ref: 1, headSha: sha }))
      .toMatchObject({ filaVazia: false, proxima: null, bloqueadas: [fila.item] });
  });

  it("conclui e já despacha a próxima até esvaziar", () => {
    let resultado = despachar(nome, montar(nome, 1, 2, 3));
    if (nome === "merges") {
      expect(() => despachar(nome, resultado.itens)).toThrow(/merge/);
      expect(() => concluir(nome, resultado.itens, { ref: 1, headSha: "b".repeat(40) })).toThrow(/headSha/);
    }
    for (const ref of [1, 2, 3]) {
      expect(resultado.proxima).toMatchObject({ ref, estado: "despachada" });
      resultado = concluir(nome, resultado.itens, { ref, headSha: sha });
      expect(resultado.concluida.ref).toBe(ref);
      expect(resultado.filaVazia).toBe(ref === 3);
    }
    expect(resultado.proxima).toBeNull();
    expect(resumir(resultado.itens)).toMatchObject({ aguardando: 0, despachada: 0, concluida: 3 });
  });
});

describe("adoção operacional", () => {
  const real = { fila: "issues", ref: 1 };
  const itens = montar("issues", 1, 2);
  const filas = { issues: despachar("issues", itens).itens, merges: [] };

  it("exige uma ocorrência consumida por despacho da mesma referência", () => {
    expect(auditar(filas, [real, real])).toMatchObject({
      operacionalPercent: 0, fracao: "1/2", foraDaFila: [real],
    });
    const fim = concluir("issues", filas.issues, { ref: 1 });
    const nova = enfileirar("issues", fim.itens, { ref: 1 });
    const issues = despachar("issues", nova.itens).itens;
    expect(auditar({ issues, merges: [] }, [real, real])).toMatchObject({
      operacionalPercent: 100, fracao: "2/2", foraDaFila: [],
    });
  });

  it("preserva consumo até desbloquear e exige novo despacho", () => {
    const bloqueio = bloquear("issues", filas.issues, 1, "CI");
    expect(bloqueio.item.despachadoEm).toBe(filas.issues[0].despachadoEm);
    const percentual = issues => auditar({ issues, merges: [] }, [real]).operacionalPercent;
    expect(percentual(bloqueio.itens)).toBe(100);
    const livre = desbloquear("issues", bloqueio.itens, 1);
    expect(livre.item).not.toHaveProperty("despachadoEm");
    expect(() => validarItem("issues", { ...livre.item, despachadoEm: agora.toISOString() }))
      .toThrow(/despachadoEm/);
    expect(percentual(livre.itens)).toBe(0);
    expect(percentual(despachar("issues", livre.itens).itens)).toBe(100);
  });

  it("zera com fila errada ou item apenas aguardando", () => {
    const fora = [{ fila: "merges", ref: 1 }, { fila: "issues", ref: 2 }];
    expect(auditar(filas, [real, ...fora])).toMatchObject({
      operacionalPercent: 0, fracao: "1/3", foraDaFila: fora,
    });
  });

  it("exige consumo e lista real não vazia", () => {
    expect(auditar({ issues: itens, merges: [] }, [real]).operacionalPercent).toBe(0);
    expect(auditar(filas, [])).toMatchObject({ operacionalPercent: 0, fracao: "0/0" });
  });

  it("conta concluída e despachada na fila certa", () => {
    const issues = concluir("issues", filas.issues, { ref: 1 }).itens;
    expect(auditar({ issues, merges: [] }, [real, { fila: "issues", ref: 2 }]))
      .toMatchObject({ operacionalPercent: 100, fracao: "2/2", foraDaFila: [] });
  });
});

describe("arquivos e CLI", () => {
  let dir, arquivos;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "filas-"));
    arquivos = caminhos(dir);
  });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  function cli(...args) {
    try {
      const out = execFileSync(process.execPath, [
        path.resolve("scripts/mami/filas.mjs"), ...args, "--dir", dir,
      ], { cwd: dir, encoding: "utf8", stdio: "pipe" });
      return { code: 0, out: JSON.parse(out) };
    } catch (erro) {
      return { code: erro.status, out: JSON.parse(typeof erro.stdout === "string" && erro.stdout.length > 0 ? erro.stdout : erro.stderr) };
    }
  }

  it.each([["paths"], ["issues", "list"], ["merges", "proxima"], ["auditar"],
    ["issues", "enqueue", "--ref", "1"]])("inicializa as duas filas com %s %s", async (...args) => {
    expect(cli(...args).code).toBe(args[0] === "auditar" ? 2 : 0);
    for (const nome of ["issues", "merges"]) {
      const registro = JSON.parse(await readFile(arquivos[nome], "utf8"));
      expect(registro.version).toBe(1);
      if (nome === "issues" && args[1] === "enqueue") expect(registro.itens[0].ref).toBe(1);
      else expect(registro.itens).toEqual([]);
    }
  });

  it("recusa corrupção na outra fila sem sobrescrever arquivos", async () => {
    const original = '{"version":1, "itens":[]}';
    await writeFile(arquivos.issues, original);
    await writeFile(arquivos.merges, "{");
    for (const args of [["paths"], ["issues", "list"], ["issues", "enqueue", "--ref", "1"], ["auditar"]]) {
      expect(cli(...args).out.erro).toMatch(/JSON corrompido/);
    }
    expect(await readFile(arquivos.issues, "utf8")).toBe(original);
    expect(await readFile(arquivos.merges, "utf8")).toBe("{");
  });

  it("sem git nem override falha fechado", () => {
    expect(() => caminhos(null, dir)).toThrow(/git-common-dir/);
  });

  it("lê ausente como vazia e recusa corrupção, versão e item inválidos", async () => {
    expect(await ler(arquivos, "issues")).toEqual([]);
    for (const bruto of ["{", '{"version":2,"itens":[]}', '{"version":1,"itens":[{}]}']) {
      await writeFile(arquivos.issues, bruto);
      await expect(ler(arquivos, "issues")).rejects.toThrow();
    }
  });

  it("serializa conclusões e enqueue concorrentes sem perder nem repetir despacho", async () => {
    const salvar = (fn) => atualizar(arquivos, "issues", fn);
    const primeira = despachar("issues", montar("issues", 1, 2, 3, 4));
    const segunda = await salvar(() => despachar("issues", primeira.itens));
    expect(await ler(arquivos, "issues")).toEqual(segunda.itens);
    const [a, b] = await Promise.all([
      salvar(itens => concluir("issues", itens, { ref: 1 })),
      salvar(itens => concluir("issues", itens, { ref: 2 })),
      salvar(itens => enfileirar("issues", itens, { ref: 5 })),
    ]);
    expect([a.proxima.ref, b.proxima.ref].sort()).toEqual([3, 4]);
    const itens = await ler(arquivos, "issues");
    expect(itens.map(i => i.ref)).toEqual([1, 2, 3, 4, 5]);
    expect(resumir(itens)).toMatchObject({ concluida: 2, despachada: 2, aguardando: 1 });
  });

  it("conclui com cota fechada e preserva a próxima até despacho explícito", () => {
    for (const ref of ["1", "2"]) cli("issues", "enqueue", "--ref", ref);
    cli("issues", "despachar");
    expect(cli("issues", "concluir", "--ref", "1", "--segurar-proxima").out).toMatchObject({
      concluida: { ref: 1, estado: "concluida" }, proxima: null, filaVazia: false,
      resumo: { aguardando: 1, despachada: 0, concluida: 1 },
    });
    expect(cli("issues", "despachar").out.proxima.ref).toBe(2);
  });

  it.each(["enqueue", "concluir"])("recusa SHA em issues %s", acao => {
    expect(cli("issues", acao, "--ref", "1", "--head-sha", sha)).toMatchObject({
      code: 2, out: { erro: expect.stringContaining("inválida: --head-sha") },
    });
  });

  it("preserva temporário residual do mesmo PID", async () => {
    const antigo = arquivos.issues + ".tmp-" + process.pid;
    await writeFile(antigo, "resíduo");
    await atualizar(arquivos, "issues", itens => enfileirar("issues", itens, { ref: 1 }));
    expect(await readFile(antigo, "utf8")).toBe("resíduo");
    expect(await ler(arquivos, "issues")).toHaveLength(1);
  });

  it("CLI informa caminhos, próxima e códigos da auditoria e recusas", () => {
    expect(cli("paths").out).toEqual({ issues: path.join(dir, "issues.json"), merges: path.join(dir, "merges.json") });
    expect(cli("issues", "despachar").code).toBe(2);
    for (const ref of ["1", "2"]) expect(cli("issues", "enqueue", "--ref", ref).code).toBe(0);
    expect(cli("issues", "despachar").out.proxima.ref).toBe(1);
    expect(cli("issues", "concluir", "--ref", "1").out.proxima.ref).toBe(2);
    expect(cli("auditar", "--despachado", "issues:1", "--despachado", "issues:2").code).toBe(0);
    expect(cli("auditar", "--despachado", "merges:1").code).toBe(2);
    expect(cli("auditar").code).toBe(2);
  });
});
