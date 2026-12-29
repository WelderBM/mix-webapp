import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseLog } from "./contrato-despacho.mjs";
import {
  atualizar, auditar, bloquear, caminhos, concluir, desbloquear, despachar,
  enfileirar, ler, proxima, resumir, validarItem,
} from "./filas.mjs";

const padraoTexto = JSON.stringify({
  versao: 1, cadenciaReconciliacaoHoras: 6, dataReavaliacao: "2099-12-31",
  passos: [{ id: "revisar", titulo: "Revisar", dono: "Ana", prazo: "2099-12-31" }],
});
const sha = "a".repeat(40);
const agora = new Date("2026-12-14T00:00:00Z");

function montar(nome, ...refs) {
  return refs.reduce((itens, ref) => enfileirar(nome, itens, {
    ref, headSha: nome === "merges" ? sha : undefined,
  }, agora).itens, []);
}

// Fixtures da regulação (#704): leitura livre (piso 42%, saldo 90%) e
// contrato válido; os testes de barramento variam um lado por vez.
const dono = "equipe";
function leituraLivre(em = agora, restantePct = 90) {
  const t = em.getTime();
  return {
    agente: dono, lidoEm: em.toISOString(),
    janela5h: { restantePct, resetEm: new Date(t + 3600000).toISOString() },
    semanal: {
      restantePct: 58 - (100 - restantePct) / 10,
      resetEm: new Date(t + 7 * 86400000).toISOString(),
    },
    janelasAteResetSemanal: 10,
  };
}
function despachoContrato(ref, extra = {}) {
  return {
    id: "frente-" + ref, issue: ref, criterio: "entregar #" + ref,
    aceite: [{ id: "A1", descricao: "aceite verificável" }],
    dono, arquivos: ["scripts/mami/filas.mjs"], porte: "media", tentativa: 1,
    ...extra,
  };
}
function regulacaoPara(ref, extra = {}) {
  const em = extra.em ?? agora;
  return {
    padraoTexto, leituras: [extra.leitura ?? leituraLivre(em)],
    conversoes: { [dono]: 10 },
    tarefa: { prioridade: "P2", custoEstimadoPct: 1, ...extra.tarefa },
    contrato: extra.contrato ?? { despacho: despachoContrato(ref) },
    ...(extra.estadoAnterior ? { estadoAnterior: extra.estadoAnterior } : {}),
  };
}
function despacharOk(nome, itens, opcoes = {}, em) {
  const alvo = proxima(itens);
  // Item enfileirado sem data fixa usa o relógio real; despacha nesse
  // instante para não violar a ordem cronológica enfileirado→despachado.
  const quando = em ?? (alvo && Date.parse(alvo.enfileiradoEm) > agora.getTime()
    ? new Date(alvo.enfileiradoEm) : agora);
  return despachar(nome, itens, {
    ...opcoes,
    regulacao: opcoes.regulacao ?? regulacaoPara(opcoes.ref ?? alvo?.ref ?? 1, { em: quando }),
  }, quando);
}
function contratoConclusao(itens, ref, extra = {}) {
  const item = itens.find((i) => i.ref === ref && i.estado === "despachada");
  const despachadoEm = item?.contrato?.despachadoEm ?? item?.despachadoEm ?? agora.toISOString();
  return {
    despacho: despachoContrato(ref, { despachadoEm }),
    confirmacao: { id: "frente-" + ref, dono, confirmadoEm: despachadoEm },
    retorno: { evidencias: [{ aceiteId: "A1", evidencia: "evidência de #" + ref }] },
    ...extra,
  };
}
function concluirOk(nome, itens, opcoes, em) {
  const item = itens.find((i) => i.ref === opcoes.ref && i.estado === "despachada");
  const quando = em ?? new Date(
    Date.parse(item?.despachadoEm ?? agora.toISOString()) + 10 * 60000);
  const proximaItem = itens.find((i) => i.estado === "aguardando");
  return concluir(nome, itens, {
    ...opcoes,
    contrato: opcoes.contrato ?? contratoConclusao(itens, opcoes.ref),
    regulacaoProxima: opcoes.segurarProxima || !proximaItem
      ? undefined
      : opcoes.regulacaoProxima ?? regulacaoPara(proximaItem.ref, { em: quando }),
  }, quando);
}

describe("ordem e validação", () => {
  it("mantém FIFO, recusa duplicada ativa e aceita reentrada após conclusão", () => {
    const itens = montar("issues", 9, 2);
    expect(proxima(itens).ref).toBe(9);
    expect(() => enfileirar("issues", itens, { ref: 9 })).toThrow(/duplicada/);
    expect(() => despacharOk("issues", itens, { ref: 2 })).toThrow(/ordem/);
    const fim = concluirOk("issues", despacharOk("issues", itens).itens, { ref: 9 });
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
    const inicio = despacharOk("issues", fila);
    expect(inicio.proxima.ref).toBe(2);
    expect(inicio.bloqueadas[0].motivo).toBe("aguarda revisão");
    const liberada = desbloquear("issues", inicio.itens, 1);
    expect(concluirOk("issues", liberada.itens, { ref: 2 }).proxima.ref).toBe(1);
  });

  it("normaliza textos e aceita o mesmo SHA em outra caixa", () => {
    const fila = enfileirar("merges", [], {
      ref: 1, agente: " equipe ", branch: " feat/x ", headSha: sha.toUpperCase(),
    });
    expect(fila.item).toMatchObject({ agente: "equipe", branch: "feat/x", headSha: sha });
    expect(bloquear("merges", fila.itens, 1, " CI ").item.motivo).toBe("CI");
    const inicio = despacharOk("merges", fila.itens, { agente: " equipe " });
    expect(inicio.proxima.agente).toBe("equipe");
    expect(concluirOk("merges", inicio.itens, { ref: 1, headSha: sha.toUpperCase() }).filaVazia).toBe(true);
  });

  it("mantém fila aberta com outra issue despachada", () => {
    const inicio = despacharOk("issues", montar("issues", 1, 2));
    const fim = concluirOk("issues", despacharOk("issues", inicio.itens).itens, { ref: 1 });
    expect(fim).toMatchObject({ filaVazia: false, proxima: null, bloqueadas: [] });
    expect(resumir(fim.itens).despachada).toBe(1);
  });

  it("recusa fila vazia e conclusão sem despacho", () => {
    expect(() => despacharOk("issues", [])).toThrow();
    expect(() => concluirOk("issues", [], { ref: 1 })).toThrow();
    expect(() => concluirOk("issues", montar("issues", 1), { ref: 1 })).toThrow();
  });
});

describe.each(["issues", "merges"])("loop de %s", (nome) => {
  it("mantém fila aberta quando só resta uma bloqueada", () => {
    const fila = bloquear(nome, montar(nome, 1, 2), 2, "CI");
    expect(concluirOk(nome, despacharOk(nome, fila.itens).itens, { ref: 1, headSha: sha }))
      .toMatchObject({ filaVazia: false, proxima: null, bloqueadas: [fila.item] });
  });

  it("conclui e já despacha a próxima até esvaziar", () => {
    let resultado = despacharOk(nome, montar(nome, 1, 2, 3));
    if (nome === "merges") {
      expect(() => despacharOk(nome, resultado.itens)).toThrow(/merge/);
      expect(() => concluirOk(nome, resultado.itens, { ref: 1, headSha: "b".repeat(40) })).toThrow(/headSha/);
    }
    for (const ref of [1, 2, 3]) {
      expect(resultado.proxima).toMatchObject({ ref, estado: "despachada" });
      resultado = concluirOk(nome, resultado.itens, { ref, headSha: sha });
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
  const filas = { issues: despacharOk("issues", itens).itens, merges: [] };

  it("exige uma ocorrência consumida por despacho da mesma referência", () => {
    expect(auditar(filas, [real, real])).toMatchObject({
      operacionalPercent: 0, fracao: "1/2", foraDaFila: [real],
    });
    const fim = concluirOk("issues", filas.issues, { ref: 1 });
    const nova = enfileirar("issues", fim.itens, { ref: 1 });
    const issues = despacharOk("issues", nova.itens).itens;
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
    expect(percentual(despacharOk("issues", livre.itens).itens)).toBe(100);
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
    const issues = concluirOk("issues", filas.issues, { ref: 1 }).itens;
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

  async function arquivoJson(nomeArquivo, valor) {
    const caminho = path.join(dir, nomeArquivo);
    await writeFile(caminho, JSON.stringify(valor));
    return caminho;
  }
  const regulacaoCli = (ref) => arquivoJson(
    "regulacao-" + ref + ".json", regulacaoPara(ref, { em: new Date() }));
  const contratoCli = (ref) => arquivoJson(
    "contrato-" + ref + ".json", contratoConclusao(cli("issues", "list").out.itens, ref));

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
    const primeira = despacharOk("issues", montar("issues", 1, 2, 3, 4));
    const segunda = await salvar(() => despacharOk("issues", primeira.itens));
    expect(await ler(arquivos, "issues")).toEqual(segunda.itens);
    const [a, b] = await Promise.all([
      salvar(itens => concluirOk("issues", itens, { ref: 1 })),
      salvar(itens => concluirOk("issues", itens, { ref: 2 })),
      salvar(itens => enfileirar("issues", itens, { ref: 5 })),
    ]);
    expect([a.proxima.ref, b.proxima.ref].sort()).toEqual([3, 4]);
    const itens = await ler(arquivos, "issues");
    expect(itens.map(i => i.ref)).toEqual([1, 2, 3, 4, 5]);
    expect(resumir(itens)).toMatchObject({ concluida: 2, despachada: 2, aguardando: 1 });
  });

  it("conclui com cota fechada e preserva a próxima até despacho explícito", async () => {
    for (const ref of ["1", "2"]) cli("issues", "enqueue", "--ref", ref);
    // Sem --regulacao/--contrato a CLI barra: nenhum caminho contorna (#704).
    expect(cli("issues", "despachar")).toMatchObject({
      code: 2, out: { erro: expect.stringContaining("sem regulação") },
    });
    expect(cli("issues", "despachar", "--regulacao", await regulacaoCli(1)).out.proxima.ref).toBe(1);
    expect(cli("issues", "concluir", "--ref", "1")).toMatchObject({
      code: 2, out: { erro: expect.stringContaining("sem contrato") },
    });
    expect(cli("issues", "concluir", "--ref", "1", "--segurar-proxima",
      "--contrato", await contratoCli(1)).out).toMatchObject({
      concluida: { ref: 1, estado: "concluida" }, proxima: null, filaVazia: false,
      resumo: { aguardando: 1, despachada: 0, concluida: 1 },
    });
    expect(cli("issues", "despachar", "--regulacao", await regulacaoCli(2)).out.proxima.ref).toBe(2);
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

  it.each([
    [undefined, "padrao-ausente"],
    ["{", "json-invalido"],
  ])("CLI retorna 2 para %s (%s)", async (texto, codigo) => {
    cli("issues", "enqueue", "--ref", "1");
    const arquivo = await arquivoJson("regulacao.json", {
      ...regulacaoPara(1, { em: new Date() }), padraoTexto: texto,
    });
    const r = cli("issues", "despachar", "--regulacao", arquivo);
    expect(r.code).toBe(2);
    expect(r.out.padrao.erros).toMatchObject([{ codigo }]);
  });

  it("CLI negada não grava despacho e próxima negada fica aguardando", async () => {
    for (const ref of ["1", "2"]) cli("issues", "enqueue", "--ref", ref);
    const negada = (ref) => arquivoJson("regulacao-negada-" + ref + ".json",
      regulacaoPara(ref, { em: new Date(), leitura: leituraLivre(new Date(), 40) }));
    expect(cli("issues", "despachar", "--regulacao", await negada(1)).code).toBe(2);
    expect((await ler(arquivos, "issues")).map((i) => i.estado))
      .toEqual(["aguardando", "aguardando"]);
    expect(cli("issues", "despachar", "--regulacao", await regulacaoCli(1)).out.proxima.ref).toBe(1);
    const fim = cli("issues", "concluir", "--ref", "1", "--contrato", await contratoCli(1),
      "--regulacao-proxima", await negada(2));
    expect(fim.out).toMatchObject({
      proxima: null, proximaSegurada: { ref: 2 },
      resumo: { concluida: 1, aguardando: 1, despachada: 0 },
    });
    expect((await ler(arquivos, "issues")).map((i) => i.estado))
      .toEqual(["concluida", "aguardando"]);
  });

  it("CLI informa caminhos, próxima e códigos da auditoria e recusas", async () => {
    expect(cli("paths").out).toEqual({ issues: path.join(dir, "issues.json"), merges: path.join(dir, "merges.json") });
    expect(cli("issues", "despachar").code).toBe(2);
    for (const ref of ["1", "2"]) expect(cli("issues", "enqueue", "--ref", ref).code).toBe(0);
    expect(cli("issues", "despachar", "--regulacao", await regulacaoCli(1)).out.proxima.ref).toBe(1);
    expect(cli("issues", "concluir", "--ref", "1", "--contrato", await contratoCli(1),
      "--regulacao-proxima", await regulacaoCli(2)).out.proxima.ref).toBe(2);
    expect(cli("auditar", "--despachado", "issues:1", "--despachado", "issues:2").code).toBe(0);
    expect(cli("auditar", "--despachado", "merges:1").code).toBe(2);
    expect(cli("auditar").code).toBe(2);
  });
});

describe("simulação ponta a ponta #704: filas × ciclo × contrato", () => {
  it("barra sem regulação, sem contrato ou com divergência de ref/agente", () => {
    const itens = montar("issues", 1);
    expect(() => despachar("issues", itens)).toThrow(/sem regulação/);
    expect(() => despachar("issues", itens, { regulacao: { leituras: [] } }))
      .toThrow(/contrato\.despacho obrigatório/);
    expect(() => despacharOk("issues", itens, { regulacao: regulacaoPara(2) }))
      .toThrow(/issue divergente/);
    expect(() => despacharOk("issues", itens, { agente: "outro" }))
      .toThrow(/agente divergente do dono/);
    expect(itens[0].estado).toBe("aguardando");
  });

  it("barra quando o ciclo nega por piso ou por frescor", () => {
    const itens = montar("issues", 1);
    expect(() => despacharOk("issues", itens, {
      regulacao: regulacaoPara(1, { leitura: leituraLivre(agora, 40) }),
    })).toThrow(/despacho barrado/);
    const velha = leituraLivre(new Date(agora.getTime() - 16 * 60000));
    expect(() => despacharOk("issues", itens, {
      regulacao: regulacaoPara(1, { leitura: velha }),
    })).toThrow(/frescor/);
    expect(itens[0].estado).toBe("aguardando");
  });

  it("barra quando o contrato nega por DoR, dono exclusivo ou TTL", () => {
    const itens = montar("issues", 1);
    expect(() => despacharOk("issues", itens, {
      regulacao: regulacaoPara(1, {
        contrato: { despacho: despachoContrato(1, { aceite: [] }) },
      }),
    })).toThrow(/contrato:.*aceite/);
    expect(() => despacharOk("issues", itens, {
      regulacao: regulacaoPara(1, {
        contrato: {
          despacho: despachoContrato(1),
          reservas: [{ id: "outra", dono: "agy-gemini", arquivos: ["scripts/mami"], ativa: true }],
        },
      }),
    })).toThrow(/conflito de dono exclusivo/);
    expect(() => despacharOk("issues", itens, {
      regulacao: regulacaoPara(1, {
        contrato: {
          despacho: despachoContrato(1, {
            porte: "pequena", despachadoEm: "2026-12-13T23:00:00.000Z",
          }),
          confirmacao: { id: "frente-1", dono, confirmadoEm: "2026-12-13T23:01:00.000Z" },
        },
      }),
    })).toThrow(/circuit-breaker/);
    expect(itens[0].estado).toBe("aguardando");
  });

  it("libera com os dois lados e concluir registra a evidência nos dois", () => {
    const inicio = despacharOk("issues", montar("issues", 1, 2));
    expect(inicio.proxima).toMatchObject({
      ref: 1, estado: "despachada", agente: dono,
      contrato: { id: "frente-1", dono, despachadoEm: agora.toISOString() },
    });
    expect(inicio.ciclo.decisao).toMatchObject({
      permitido: true, contrato: { liberado: true, estado: "aguardando-confirmacao" },
    });
    expect(inicio.ciclo.estado.agentes[dono].ultimaLeitura.lidoEm).toBe(agora.toISOString());
    const contrato = contratoConclusao(inicio.itens, 1, {
      checkpoints: [{
        id: "frente-1", dono, nota: "metade",
        em: new Date(agora.getTime() + 5 * 60000).toISOString(),
      }],
    });
    const fim = concluirOk("issues", inicio.itens, { ref: 1, contrato });
    expect(fim.concluida.evidencias).toEqual([{ aceiteId: "A1", evidencia: "evidência de #1" }]);
    expect(fim.contrato).toMatchObject({ estado: "fechado", podeFechar: true });
    expect(fim.contrato.evidencias).toEqual(fim.concluida.evidencias);
    const retorno = JSON.parse(fim.log.at(-1));
    expect(retorno).toMatchObject({ tipo: "retorno", resultado: "concluido" });
    expect(retorno.evidencias).toEqual(fim.concluida.evidencias);
    // Log completo do contrato (despacho+início+checkpoint+retorno) é aceito
    // pelo parseLog e a próxima já saiu despachada com contrato próprio.
    expect(parseLog([...inicio.log, ...fim.log].join("\n")).ok).toBe(true);
    expect(fim.proxima).toMatchObject({ ref: 2, estado: "despachada", contrato: { id: "frente-2" } });
    expect(JSON.parse(fim.logProxima[0])).toMatchObject({ tipo: "despacho", id: "frente-2" });
  });

  it("concluir sem evidência, sem confirmação, tardio ou divergente não fecha", () => {
    const inicio = despacharOk("issues", montar("issues", 1));
    const semEvidencia = contratoConclusao(inicio.itens, 1, { retorno: { evidencias: [] } });
    expect(() => concluirOk("issues", inicio.itens, { ref: 1, contrato: semEvidencia }))
      .toThrow(/conclusão barrada pelo contrato/);
    const semConfirmacao = contratoConclusao(inicio.itens, 1);
    delete semConfirmacao.confirmacao;
    expect(() => concluirOk("issues", inicio.itens, { ref: 1, contrato: semConfirmacao }))
      .toThrow(/conclusão barrada pelo contrato/);
    expect(() => concluirOk("issues", inicio.itens, { ref: 1 },
      new Date(agora.getTime() + 60 * 60000))).toThrow(/circuit-breaker/);
    const divergente = contratoConclusao(inicio.itens, 1);
    divergente.despacho = { ...divergente.despacho, id: "frente-outra" };
    expect(() => concluirOk("issues", inicio.itens, { ref: 1, contrato: divergente }))
      .toThrow(/divergente do registrado/);
    expect(() => concluir("issues", inicio.itens, { ref: 1 })).toThrow(/sem contrato/);
    expect(inicio.itens[0].estado).toBe("despachada");
  });

  it("exige o padrão no despacho e o revalida ao avançar a fila", () => {
    const itens = montar("issues", 1, 2);
    const regulacao = regulacaoPara(1);
    delete regulacao.padraoTexto;
    expect(() => despacharOk("issues", itens, { regulacao })).toThrow(/padrao-ausente/);
    const inicio = despacharOk("issues", itens);
    expect(inicio.ciclo.padrao).toMatchObject({ versao: 1, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
    const fim = concluirOk("issues", inicio.itens, {
      ref: 1, regulacaoProxima: { ...regulacaoPara(2), padraoTexto: "{" },
    });
    expect(fim.proximaSegurada.motivo).toContain("json-invalido");
    expect(resumir(fim.itens)).toMatchObject({ concluida: 1, aguardando: 1 });
  });

  it("próxima sem regulação ou com negativa fica segurada; liberada despacha", () => {
    const inicio = despacharOk("issues", montar("issues", 1, 2));
    const semRegulacao = concluir("issues", inicio.itens, {
      ref: 1, contrato: contratoConclusao(inicio.itens, 1),
    }, new Date(agora.getTime() + 10 * 60000));
    expect(semRegulacao).toMatchObject({
      proxima: null, filaVazia: false,
      proximaSegurada: { ref: 2, motivo: expect.stringContaining("sem regulação") },
    });
    expect(resumir(semRegulacao.itens)).toMatchObject({ concluida: 1, aguardando: 1 });
    const quando = new Date(agora.getTime() + 10 * 60000);
    const negada = concluirOk("issues", inicio.itens, {
      ref: 1,
      regulacaoProxima: regulacaoPara(2, { em: quando, leitura: leituraLivre(quando, 40) }),
    });
    expect(negada.proxima).toBeNull();
    expect(negada.proximaSegurada).toMatchObject({
      ref: 2, motivo: expect.stringContaining("despacho barrado"),
    });
    const liberada = concluirOk("issues", inicio.itens, { ref: 1 });
    expect(liberada.proxima).toMatchObject({ ref: 2, estado: "despachada" });
    expect(liberada.proximaSegurada).toBeNull();
  });
});

describe("correções da revisão-chefe do PR #705", () => {
  it("concluir não troca porte/TTL nem encolhe o aceite do despacho", () => {
    const inicio = despacharOk("issues", montar("issues", 1), {
      regulacao: regulacaoPara(1, {
        contrato: {
          despacho: despachoContrato(1, {
            porte: "pequena",
            aceite: [
              { id: "A1", descricao: "um" }, { id: "A2", descricao: "dois" },
            ],
          }),
        },
      }),
    });
    expect(inicio.proxima.contrato).toMatchObject({ porte: "pequena", aceiteIds: ["A1", "A2"] });
    const trocado = contratoConclusao(inicio.itens, 1);
    trocado.despacho = { ...trocado.despacho, porte: "grande" };
    expect(() => concluirOk("issues", inicio.itens, { ref: 1, contrato: trocado }))
      .toThrow(/divergente do registrado/);
    const encolhido = contratoConclusao(inicio.itens, 1);
    encolhido.despacho = {
      ...encolhido.despacho, porte: "pequena",
      aceite: [{ id: "A1", descricao: "um" }],
    };
    expect(() => concluirOk("issues", inicio.itens, { ref: 1, contrato: encolhido }))
      .toThrow(/divergente do registrado/);
    expect(inicio.itens[0].estado).toBe("despachada");
  });

  it("tarefa.estado rodando não contorna a regulação de despacho novo", () => {
    const itens = montar("issues", 1);
    expect(() => despacharOk("issues", itens, {
      regulacao: regulacaoPara(1, {
        leitura: leituraLivre(agora, 40), tarefa: { estado: "rodando" },
      }),
    })).toThrow(/despacho barrado/);
  });

  it("desbloquear após despacho limpa agente e permite redespachar a outro", () => {
    const inicio = despacharOk("issues", montar("issues", 1));
    const bloqueada = bloquear("issues", inicio.itens, 1, "cota do dono");
    const livre = desbloquear("issues", bloqueada.itens, 1);
    expect(livre.item).not.toHaveProperty("agente");
    expect(livre.item).not.toHaveProperty("contrato");
    const outro = "agy-gemini";
    const redespacho = despachar("issues", livre.itens, {
      regulacao: {
        padraoTexto, leituras: [{ ...leituraLivre(), agente: outro }],
        conversoes: { [outro]: 10 },
        tarefa: { prioridade: "P2", custoEstimadoPct: 1 },
        contrato: { despacho: despachoContrato(1, { id: "frente-1b", dono: outro }) },
      },
    }, agora);
    expect(redespacho.proxima).toMatchObject({
      agente: outro, contrato: { id: "frente-1b", dono: outro },
    });
  });

  it("checkpoint ignorado pelo contrato não entra no log da frente", () => {
    const inicio = despacharOk("issues", montar("issues", 1));
    const contrato = contratoConclusao(inicio.itens, 1, {
      checkpoints: [
        null,
        { id: "frente-1", dono: "outro", nota: "forjado", em: agora.toISOString() },
        { id: "outra", dono, nota: "de outra frente", em: agora.toISOString() },
        {
          id: "frente-1", dono, nota: "válido",
          em: new Date(agora.getTime() + 5 * 60000).toISOString(),
        },
      ],
    });
    const fim = concluirOk("issues", inicio.itens, { ref: 1, contrato });
    expect(fim.log.join("\n")).not.toContain("forjado");
    expect(fim.log.join("\n")).not.toContain("de outra frente");
    expect(fim.log.join("\n")).toContain("válido");
    expect(parseLog([...inicio.log, ...fim.log].join("\n")).ok).toBe(true);
  });
});

describe("menor da re-revisão do PR #705: asserções M1/M2/M3", () => {
  it("M1: id/dono com espaços nas pontas barra antes do ciclo", () => {
    const itens = montar("issues", 1);
    for (const extra of [{ id: " frente-1 " }, { dono: " equipe " }]) {
      expect(() => despacharOk("issues", itens, {
        regulacao: regulacaoPara(1, { contrato: { despacho: despachoContrato(1, extra) } }),
      })).toThrow(/inválido \(texto sem espaço nas pontas\)/);
    }
  });

  it("M2: concluidoEm acompanha o retornadoEm explícito e o log", () => {
    const inicio = despacharOk("issues", montar("issues", 1));
    const retornadoEm = new Date(agora.getTime() + 8 * 60000).toISOString();
    const contrato = contratoConclusao(inicio.itens, 1, {
      retorno: {
        retornadoEm,
        evidencias: [{ aceiteId: "A1", evidencia: "evidência de #1" }],
      },
    });
    const fim = concluirOk("issues", inicio.itens, { ref: 1, contrato });
    expect(fim.concluida.concluidoEm).toBe(retornadoEm);
    expect(JSON.parse(fim.log.at(-1)).em).toBe(retornadoEm);
  });

  it("M3: negativa devolve o estado do ciclo no erro e na próxima segurada", () => {
    const itens = montar("issues", 1, 2);
    let erro;
    try {
      despacharOk("issues", itens, {
        regulacao: regulacaoPara(1, { leitura: leituraLivre(agora, 40) }),
      });
    } catch (e) { erro = e; }
    expect(erro.ciclo.decisao.permitido).toBe(false);
    expect(erro.ciclo.estado.agentes[dono]).toBeDefined();
    const inicio = despacharOk("issues", itens);
    const quando = new Date(agora.getTime() + 10 * 60000);
    const negada = concluirOk("issues", inicio.itens, {
      ref: 1,
      regulacaoProxima: regulacaoPara(2, { em: quando, leitura: leituraLivre(quando, 40) }),
    });
    expect(negada.proximaSegurada.cicloEstado.agentes[dono]).toBeDefined();
  });
});
