import { describe, expect, it } from "vitest";
import {
  LIMITE_TENTATIVAS,
  PORTES,
  SLA_CONFIRMACAO_MIN,
  TIPOS_LOG,
  TTL_BASE_MIN,
  VERSAO_LOG,
  avaliarCiclo,
  decidirEscalonamento,
  formatarLog,
  parseLog,
  ttlParaPorte,
  validarDoR,
  validarRetorno,
} from "./contrato-despacho.mjs";

const T0 = "2026-12-14T10:00:00-03:00";
const em = (min) => new Date(Date.parse(T0) + min * 60_000).toISOString();
const ID = "frente-691-a";
const DONO = "agente-codex";

function despachoBase(extra = {}) {
  return {
    id: ID,
    issue: 691,
    criterio: "contrato de despacho puro com DoR e TTL",
    aceite: [
      { id: "A1", descricao: "DoR barra despacho incompleto" },
      { id: "A2", descricao: "log JSONL validado" },
    ],
    dono: DONO,
    arquivos: ["scripts/mami/contrato-despacho.mjs", "docs/mami/contrato-despacho.md"],
    porte: "pequena",
    despachadoEm: T0,
    tentativa: 1,
    ...extra,
  };
}

const confirmacao = (min, extra = {}) => ({ id: ID, dono: DONO, confirmadoEm: em(min), ...extra });
const checkpoint = (min, nota = "progresso parcial") => ({ id: ID, dono: DONO, em: em(min), nota });
const retornoBase = (min, extra = {}) => ({
  id: ID,
  dono: DONO,
  retornadoEm: em(min),
  resultado: "concluido",
  evidencias: [
    { aceiteId: "A1", evidencia: "teste validarDoR verde" },
    { aceiteId: "A2", evidencia: "parseLog ok no fluxo feliz" },
  ],
  ...extra,
});

const ev = (tipo, min, extra = {}) => ({ versao: 1, tipo, id: ID, em: em(min), dono: DONO, ...extra });
const evDespacho = (min = 0, extra = {}) =>
  ev("despacho", min, {
    issue: 691,
    porte: "pequena",
    arquivos: ["scripts/mami/contrato-despacho.mjs"],
    tentativa: 1,
    ...extra,
  });
const evRetorno = (min) =>
  ev("retorno", min, {
    resultado: "concluido",
    evidencias: [{ aceiteId: "A1", evidencia: "teste verde" }],
  });

const temMotivo = (resultado, padrao) => resultado.motivos.some((motivo) => padrao.test(motivo));
const jsonl = (eventos) => eventos.map((evento) => JSON.stringify(evento)).join("\n");

describe("constantes", () => {
  it("expõe números do contrato congelados", () => {
    expect(TTL_BASE_MIN).toBe(25);
    expect(LIMITE_TENTATIVAS).toBe(3);
    expect(VERSAO_LOG).toBe(1);
    expect(SLA_CONFIRMACAO_MIN).toBe(5);
    expect(Object.isFrozen(PORTES)).toBe(true);
    expect(Object.isFrozen(TIPOS_LOG)).toBe(true);
    expect({ ...PORTES }).toEqual({ pequena: 1, media: 2, grande: 4 });
    expect([...TIPOS_LOG]).toEqual(["despacho", "inicio", "checkpoint", "retorno", "escalonamento"]);
  });
});

describe("ttlParaPorte", () => {
  it("é proporcional ao porte", () => {
    expect(ttlParaPorte("pequena")).toBe(25);
    expect(ttlParaPorte("media")).toBe(50);
    expect(ttlParaPorte("grande")).toBe(100);
  });

  it("porte inválido devolve null", () => {
    expect(ttlParaPorte("enorme")).toBeNull();
    expect(ttlParaPorte(undefined)).toBeNull();
    expect(ttlParaPorte("toString")).toBeNull();
    expect(ttlParaPorte(2)).toBeNull();
  });
});

describe("validarDoR", () => {
  it("despacho completo passa com TTL e expiração", () => {
    const r = validarDoR(despachoBase());
    expect(r).toEqual({ podeDespachar: true, motivos: [], ttlMinutos: 25, expiraEm: em(25) });
    expect(validarDoR(despachoBase({ porte: "grande" })).expiraEm).toBe(em(100));
  });

  it("despacho ausente barra", () => {
    for (const valor of [undefined, null, "x", []]) {
      const r = validarDoR(valor);
      expect(r.podeDespachar).toBe(false);
      expect(r.ttlMinutos).toBeNull();
      expect(r.expiraEm).toBeNull();
    }
  });

  const casos = [
    [{ id: "" }, /^id/],
    [{ issue: 0 }, /issue/],
    [{ issue: "691" }, /issue/],
    [{ criterio: "  " }, /critério/],
    [{ aceite: [] }, /aceite/],
    [{ aceite: [{ id: "A1", descricao: "x" }, { id: "A1", descricao: "y" }] }, /duplicado/],
    [{ aceite: [{ id: "A1" }] }, /descrição/],
    [{ dono: "" }, /dono/],
    [{ arquivos: [] }, /arquivos/],
    [{ arquivos: ["/etc/passwd"] }, /caminho/],
    [{ arquivos: ["../fora.md"] }, /caminho/],
    [{ arquivos: ["a/./b.md"] }, /caminho/],
    [{ arquivos: ["a\\b.md"] }, /caminho/],
    [{ arquivos: ["C:/x.md"] }, /caminho/],
    [{ arquivos: ["a.md", "a.md"] }, /duplicado/],
    [{ porte: "enorme" }, /porte/],
    [{ despachadoEm: "2026-12-14 10:00" }, /despachadoEm/],
    [{ despachadoEm: "2026-12-14T10:00:00" }, /despachadoEm/],
    [{ despachadoEm: "2026-02-30T10:00:00Z" }, /despachadoEm/],
    [{ tentativa: 0 }, /tentativa/],
    [{ tentativa: 1.5 }, /tentativa/],
    [{ tentativa: 4 }, /limite/],
    [{ itemParada: "inventado" }, /itemParada/],
  ];
  for (const [extra, padrao] of casos) {
    it(`barra ${JSON.stringify(extra)}`, () => {
      const r = validarDoR(despachoBase(extra));
      expect(r.podeDespachar).toBe(false);
      expect(temMotivo(r, padrao)).toBe(true);
    });
  }

  it("buraco em array de arquivos ou aceite barra", () => {
    const arquivos = new Array(2);
    arquivos[0] = "a.md";
    expect(validarDoR(despachoBase({ arquivos })).podeDespachar).toBe(false);
    const aceite = new Array(2);
    aceite[0] = { id: "A1", descricao: "x" };
    expect(validarDoR(despachoBase({ aceite })).podeDespachar).toBe(false);
  });

  it("itemParada da lista é aceito", () => {
    expect(validarDoR(despachoBase({ itemParada: "producao" })).podeDespachar).toBe(true);
  });

  it("conflito de dono exclusivo por prefixo de diretório barra nomeando arquivo e dono", () => {
    const reservas = [{ id: "frente-outra", dono: "agente-claude", arquivos: ["scripts/mami"], ativa: true }];
    const r = validarDoR(despachoBase(), reservas);
    expect(r.podeDespachar).toBe(false);
    expect(temMotivo(r, /scripts\/mami\/contrato-despacho\.mjs.*agente-claude/)).toBe(true);
  });

  it("conflito de arquivo idêntico barra", () => {
    const reservas = [
      { id: "frente-outra", dono: "agente-claude", arquivos: ["docs/mami/contrato-despacho.md"], ativa: true },
    ];
    const r = validarDoR(despachoBase(), reservas);
    expect(r.podeDespachar).toBe(false);
    expect(temMotivo(r, /docs\/mami\/contrato-despacho\.md.*agente-claude/)).toBe(true);
  });

  it("reserva inativa, da própria frente ou sem sobreposição real não barra", () => {
    const reservas = [
      { id: "frente-velha", dono: "agente-x", arquivos: ["scripts/mami"], ativa: false },
      { id: ID, dono: DONO, arquivos: ["scripts/mami/contrato-despacho.mjs"], ativa: true },
      { id: "frente-vizinha", dono: "agente-y", arquivos: ["scripts/mami/contrato-despacho.mjs.bak"], ativa: true },
    ];
    expect(validarDoR(despachoBase(), reservas).podeDespachar).toBe(true);
  });

  it("reservas inválidas fecham", () => {
    expect(validarDoR(despachoBase(), "nada").podeDespachar).toBe(false);
    expect(validarDoR(despachoBase(), [{ id: "x", dono: "y", arquivos: ["a"] }]).podeDespachar).toBe(false);
    expect(validarDoR(despachoBase(), [null]).podeDespachar).toBe(false);
    expect(
      validarDoR(despachoBase(), [{ id: "x", dono: "y", arquivos: ["../a"], ativa: true }]).podeDespachar,
    ).toBe(false);
  });
});

describe("decidirEscalonamento", () => {
  it("tentativa abaixo do limite vai ao coordenador para redespacho", () => {
    const r = decidirEscalonamento({ motivo: "TTL estourado", tentativa: 1 });
    expect(r.escalonar).toBe(true);
    expect(r.destino).toBe("coordenador");
    expect(r.ordem).toEqual(["coordenador", "revisor-chefe"]);
    expect(r.acordarWelder).toBe(false);
    expect(r.acordarDona).toBe(false);
    expect(r.motivo).toMatch(/outro fornecedor/);
  });

  it("tentativas esgotadas vão ao revisor-chefe sem acordar Welder", () => {
    const r = decidirEscalonamento({ motivo: "falhou de novo", tentativa: LIMITE_TENTATIVAS });
    expect(r.destino).toBe("revisor-chefe");
    expect(r.acordarWelder).toBe(false);
    expect(r.acordarDona).toBe(false);
  });

  it("item da lista de parada acorda quem autoriza", () => {
    const welder = decidirEscalonamento({ motivo: "bloqueado", tentativa: 1, itemParada: "producao" });
    expect(welder.destino).toBe("Welder");
    expect(welder.acordarWelder).toBe(true);
    expect(welder.acordarDona).toBe(false);
    expect(welder.ordem).toEqual(["coordenador", "revisor-chefe", "Welder"]);
    const dona = decidirEscalonamento({ motivo: "preço", tentativa: 2, itemParada: "politica-loja" });
    expect(dona.destino).toBe("dona");
    expect(dona.acordarDona).toBe(true);
    expect(dona.acordarWelder).toBe(false);
  });

  it("entrada inválida escala ao coordenador e nunca acorda ninguém", () => {
    const entradas = [
      undefined,
      {},
      { motivo: "x", tentativa: "2" },
      { motivo: "", tentativa: 1 },
      { motivo: "x", tentativa: 1, itemParada: "inventado" },
    ];
    for (const entrada of entradas) {
      const r = decidirEscalonamento(entrada);
      expect(r.escalonar).toBe(true);
      expect(r.destino).toBe("coordenador");
      expect(r.acordarWelder).toBe(false);
      expect(r.acordarDona).toBe(false);
    }
  });
});

describe("validarRetorno", () => {
  it("retorno concluído com evidência completa dentro do TTL fecha", () => {
    const r = validarRetorno(despachoBase(), retornoBase(20));
    expect(r).toEqual({ podeFechar: true, escalonar: false, escalonamento: null, motivos: [] });
  });

  it("retorno sem evidência de um item não fecha e escala", () => {
    const r = validarRetorno(
      despachoBase(),
      retornoBase(20, { evidencias: [{ aceiteId: "A1", evidencia: "ok" }] }),
    );
    expect(r.podeFechar).toBe(false);
    expect(r.escalonar).toBe(true);
    expect(r.escalonamento.destino).toBe("coordenador");
    expect(temMotivo(r, /A2: sem evidência/)).toBe(true);
  });

  it("evidências vazias, desconhecidas, duplicadas ou em branco não fecham", () => {
    const listas = [
      [],
      undefined,
      [{ aceiteId: "A1", evidencia: "ok" }, { aceiteId: "A2", evidencia: "ok" }, { aceiteId: "A9", evidencia: "x" }],
      [{ aceiteId: "A1", evidencia: "ok" }, { aceiteId: "A1", evidencia: "ok" }, { aceiteId: "A2", evidencia: "ok" }],
      [{ aceiteId: "A1", evidencia: "ok" }, { aceiteId: "A2", evidencia: "  " }],
    ];
    for (const evidencias of listas) {
      expect(validarRetorno(despachoBase(), retornoBase(20, { evidencias })).podeFechar).toBe(false);
    }
  });

  it("retorno tardio não fecha (circuit-breaker)", () => {
    const r = validarRetorno(despachoBase(), retornoBase(26));
    expect(r.podeFechar).toBe(false);
    expect(temMotivo(r, /circuit-breaker/)).toBe(true);
  });

  it("falhou/bloqueado não fecham e escalonam conforme tentativa e parada", () => {
    const primeira = validarRetorno(despachoBase(), retornoBase(10, { resultado: "falhou" }));
    expect(primeira.podeFechar).toBe(false);
    expect(primeira.escalonamento.destino).toBe("coordenador");
    const ultima = validarRetorno(despachoBase({ tentativa: 3 }), retornoBase(10, { resultado: "falhou" }));
    expect(ultima.escalonamento.destino).toBe("revisor-chefe");
    expect(ultima.escalonamento.acordarWelder).toBe(false);
    const custo = validarRetorno(
      despachoBase({ itemParada: "custo" }),
      retornoBase(10, { resultado: "bloqueado" }),
    );
    expect(custo.escalonamento.destino).toBe("Welder");
    expect(custo.escalonamento.acordarWelder).toBe(true);
  });

  it("id, dono, data ou resultado inválidos não fecham", () => {
    const retornos = [
      retornoBase(10, { id: "outra" }),
      retornoBase(10, { dono: "intruso" }),
      retornoBase(10, { retornadoEm: "ontem" }),
      retornoBase(10, { retornadoEm: em(-1) }),
      retornoBase(10, { resultado: "talvez" }),
      undefined,
      null,
    ];
    for (const retorno of retornos) {
      expect(validarRetorno(despachoBase(), retorno).podeFechar).toBe(false);
    }
  });

  it("despacho inválido nunca fecha", () => {
    expect(validarRetorno(undefined, retornoBase(10)).podeFechar).toBe(false);
    expect(validarRetorno(despachoBase({ aceite: [] }), retornoBase(10)).podeFechar).toBe(false);
  });
});

describe("avaliarCiclo", () => {
  it("entrada inválida fica barrada", () => {
    const r = avaliarCiclo(undefined);
    expect(r.estado).toBe("barrado-dor");
    expect(r.podeDespachar).toBe(false);
    expect(r.podeFechar).toBe(false);
  });

  it("tentativa acima do limite é barrada e o impasse vai ao revisor-chefe", () => {
    const r = avaliarCiclo({ despacho: despachoBase({ tentativa: 4 }), agora: em(1) });
    expect(r.estado).toBe("barrado-dor");
    expect(r.escalonar).toBe(true);
    expect(r.destinoEscalonamento).toBe("revisor-chefe");
    expect(r.acordarWelder).toBe(false);
  });

  it("aguarda confirmação dentro do SLA, inclusive no limite exato", () => {
    for (const minuto of [0, 2, SLA_CONFIRMACAO_MIN]) {
      const r = avaliarCiclo({ despacho: despachoBase(), agora: em(minuto) });
      expect(r.estado).toBe("aguardando-confirmacao");
      expect(r.podeDespachar).toBe(true);
      expect(r.escalonar).toBe(false);
      expect(r.expiraEm).toBe(em(25));
    }
  });

  it("confirmação de outro dono é ignorada", () => {
    const r = avaliarCiclo({
      despacho: despachoBase(),
      confirmacao: confirmacao(1, { dono: "intruso" }),
      agora: em(3),
    });
    expect(r.estado).toBe("aguardando-confirmacao");
    expect(temMotivo(r, /outro dono/)).toBe(true);
  });

  it("confirmação fora do SLA escala", () => {
    const r = avaliarCiclo({ despacho: despachoBase(), confirmacao: confirmacao(7), agora: em(8) });
    expect(r.estado).toBe("escalonado");
    expect(r.escalonar).toBe(true);
  });

  it("em execução informa o próximo checkpoint", () => {
    const semCheckpoint = avaliarCiclo({ despacho: despachoBase(), confirmacao: confirmacao(1), agora: em(5) });
    expect(semCheckpoint.estado).toBe("em-execucao");
    expect(semCheckpoint.proximoCheckpointEm).toBe(em(10));
    expect(semCheckpoint.motivos).toEqual([]);
    const comCheckpoint = avaliarCiclo({
      despacho: despachoBase(),
      confirmacao: confirmacao(1),
      checkpoints: [checkpoint(8)],
      agora: em(12),
    });
    expect(comCheckpoint.estado).toBe("em-execucao");
    expect(comCheckpoint.proximoCheckpointEm).toBe(em(17));
  });

  it("checkpoint atrasado escala ao coordenador", () => {
    const r = avaliarCiclo({ despacho: despachoBase(), confirmacao: confirmacao(1), agora: em(11) });
    expect(r.estado).toBe("escalonado");
    expect(r.destinoEscalonamento).toBe("coordenador");
    expect(r.acordarWelder).toBe(false);
    expect(temMotivo(r, /checkpoint atrasado/)).toBe(true);
  });

  it("checkpoints que não são lista fecham", () => {
    const r = avaliarCiclo({
      despacho: despachoBase(),
      confirmacao: confirmacao(1),
      checkpoints: "muitos",
      agora: em(3),
    });
    expect(r.estado).toBe("escalonado");
  });

  it("agora inválido ou anterior ao despacho nunca libera", () => {
    for (const agora of [undefined, "2026-12-14T09:00:00", em(-1)]) {
      const r = avaliarCiclo({
        despacho: despachoBase(),
        confirmacao: confirmacao(1),
        retorno: retornoBase(20),
        agora,
      });
      expect(r.estado).toBe("escalonado");
      expect(r.podeDespachar).toBe(false);
      expect(r.podeFechar).toBe(false);
    }
  });

  it("retorno no futuro em relação a agora não fecha", () => {
    const r = avaliarCiclo({
      despacho: despachoBase(),
      confirmacao: confirmacao(1),
      retorno: retornoBase(20),
      agora: em(15),
    });
    expect(r.estado).toBe("escalonado");
    expect(r.podeFechar).toBe(false);
  });

  it("retorno válido com checkpoint atrasado fecha e registra o atraso", () => {
    const r = avaliarCiclo({
      despacho: despachoBase(),
      confirmacao: confirmacao(1),
      retorno: retornoBase(20),
      agora: em(21),
    });
    expect(r.estado).toBe("fechado");
    expect(r.podeFechar).toBe(true);
    expect(r.escalonar).toBe(false);
    expect(temMotivo(r, /checkpoint atrasado.*não barra o fechamento/)).toBe(true);
  });
});

describe("formatarLog", () => {
  it("formata eventos válidos em uma linha", () => {
    const linha = formatarLog(ev("checkpoint", 8, { nota: "linha 1\nlinha 2" }));
    expect(typeof linha).toBe("string");
    expect(linha.includes("\n")).toBe(false);
    expect(JSON.parse(linha).nota).toBe("linha 1\nlinha 2");
  });

  it("rejeita eventos inválidos", () => {
    const invalidos = [
      undefined,
      [],
      { ...evDespacho(), versao: 2 },
      ev("outro", 1),
      { ...ev("inicio", 1), em: "2026-12-14T10:00:00" },
      { ...ev("inicio", 1), dono: "" },
      ev("checkpoint", 2),
      ev("retorno", 3),
      ev("retorno", 3, { evidencias: [] }),
      ev("retorno", 3, { evidencias: [{ aceiteId: "A1", evidencia: "" }] }),
      ev("retorno", 3, { resultado: "talvez", evidencias: [{ aceiteId: "A1", evidencia: "ok" }] }),
      ev("escalonamento", 4, { motivo: "silêncio" }),
      ev("escalonamento", 4, { destino: "qualquer", motivo: "silêncio" }),
      ev("escalonamento", 4, { destino: "coordenador" }),
      ev("despacho", 0, { porte: "pequena", arquivos: ["a.md"], tentativa: 1 }),
      evDespacho(0, { arquivos: ["../x.md"] }),
      evDespacho(0, { tentativa: 4 }),
      evDespacho(0, { porte: "enorme" }),
    ];
    for (const evento of invalidos) expect(formatarLog(evento)).toBeNull();
  });

  it("evento cíclico devolve null em vez de lançar", () => {
    const evento = ev("inicio", 1);
    evento.eu = evento;
    expect(formatarLog(evento)).toBeNull();
  });
});

describe("parseLog", () => {
  it("aceita log válido ignorando linhas vazias", () => {
    const texto = `${jsonl([evDespacho(0), ev("inicio", 1)])}\n\n${JSON.stringify(evRetorno(9))}\n`;
    const r = parseLog(texto);
    expect(r.ok).toBe(true);
    expect(r.eventos).toHaveLength(3);
    expect(r.erros).toEqual([]);
  });

  it("escalonamento sem início (silêncio) é sequência válida", () => {
    const r = parseLog(
      jsonl([evDespacho(0), ev("escalonamento", 6, { destino: "coordenador", motivo: "silêncio" })]),
    );
    expect(r.ok).toBe(true);
  });

  const invalidos = [
    ["não texto", undefined],
    ["vazio", ""],
    ["JSON inválido", `${JSON.stringify(evDespacho(0))}\n{quebrado`],
    ["linha que não é objeto", `${JSON.stringify(evDespacho(0))}\n[]`],
    ["despacho fora da primeira posição", jsonl([ev("inicio", 0), evDespacho(1)])],
    ["despacho repetido", jsonl([evDespacho(0), evDespacho(1)])],
    ["checkpoint antes do inicio", jsonl([evDespacho(0), ev("checkpoint", 1, { nota: "x" })])],
    ["retorno antes do inicio", jsonl([evDespacho(0), evRetorno(1)])],
    ["inicio repetido", jsonl([evDespacho(0), ev("inicio", 1), ev("inicio", 2)])],
    ["evento após retorno", jsonl([evDespacho(0), ev("inicio", 1), evRetorno(5), ev("checkpoint", 6, { nota: "x" })])],
    ["retorno repetido", jsonl([evDespacho(0), ev("inicio", 1), evRetorno(5), evRetorno(6)])],
    [
      "evento após escalonamento",
      jsonl([evDespacho(0), ev("escalonamento", 6, { destino: "coordenador", motivo: "x" }), ev("inicio", 7)]),
    ],
    ["id diferente", jsonl([evDespacho(0), { ...ev("inicio", 1), id: "outra" }])],
    ["dono diferente", jsonl([evDespacho(0), { ...ev("inicio", 1), dono: "intruso" }])],
    ["fora de ordem cronológica", jsonl([evDespacho(0), ev("inicio", 5), ev("checkpoint", 3, { nota: "x" })])],
  ];
  for (const [nome, texto] of invalidos) {
    it(`rejeita: ${nome}`, () => {
      const r = parseLog(texto);
      expect(r.ok).toBe(false);
      expect(r.erros.length).toBeGreaterThan(0);
    });
  }
});

describe("simulação ponta a ponta do aceite #691", () => {
  it("sem DoR o despacho é barrado na entrada", () => {
    const r = avaliarCiclo({ despacho: despachoBase({ criterio: "", aceite: [] }), agora: em(0) });
    expect(r.estado).toBe("barrado-dor");
    expect(r.podeDespachar).toBe(false);
    expect(r.escalonar).toBe(false);
  });

  it("conflito de dono de arquivo é barrado na entrada", () => {
    const r = avaliarCiclo({
      despacho: despachoBase(),
      reservas: [{ id: "frente-698", dono: "agente-claude", arquivos: ["scripts/mami"], ativa: true }],
      agora: em(0),
    });
    expect(r.estado).toBe("barrado-dor");
    expect(temMotivo(r, /agente-claude/)).toBe(true);
  });

  it("fluxo feliz: despacho → confirmação → checkpoint → retorno com evidência fecha, com log", () => {
    const despacho = despachoBase();
    const passos = [];
    passos.push(avaliarCiclo({ despacho, agora: em(0) }));
    passos.push(avaliarCiclo({ despacho, confirmacao: confirmacao(1), agora: em(2) }));
    passos.push(
      avaliarCiclo({ despacho, confirmacao: confirmacao(1), checkpoints: [checkpoint(8)], agora: em(9) }),
    );
    passos.push(
      avaliarCiclo({
        despacho,
        confirmacao: confirmacao(1),
        checkpoints: [checkpoint(8), checkpoint(16)],
        retorno: retornoBase(22),
        agora: em(23),
      }),
    );
    expect(passos.map((p) => p.estado)).toEqual([
      "aguardando-confirmacao",
      "em-execucao",
      "em-execucao",
      "fechado",
    ]);
    expect(passos[3].podeFechar).toBe(true);
    expect(passos[3].motivos).toEqual([]);

    const linhas = [
      evDespacho(0, { arquivos: despacho.arquivos }),
      ev("inicio", 1),
      ev("checkpoint", 8, { nota: "DoR implementado" }),
      ev("checkpoint", 16, { nota: "log implementado" }),
      ev("retorno", 22, { resultado: "concluido", evidencias: retornoBase(22).evidencias }),
    ].map(formatarLog);
    expect(linhas.every((linha) => typeof linha === "string")).toBe(true);
    const log = parseLog(linhas.join("\n"));
    expect(log.ok).toBe(true);
    expect(log.eventos.map((e) => e.tipo)).toEqual(["despacho", "inicio", "checkpoint", "checkpoint", "retorno"]);
  });

  it("TTL estourado escala e retorno tardio não fecha", () => {
    const despacho = despachoBase();
    const base = {
      despacho,
      confirmacao: confirmacao(1),
      checkpoints: [checkpoint(9), checkpoint(17), checkpoint(24)],
    };
    const semRetorno = avaliarCiclo({ ...base, agora: em(26) });
    expect(semRetorno.estado).toBe("escalonado");
    expect(semRetorno.destinoEscalonamento).toBe("coordenador");
    expect(semRetorno.acordarWelder).toBe(false);
    expect(temMotivo(semRetorno, /circuit-breaker/)).toBe(true);
    const tardio = avaliarCiclo({ ...base, retorno: retornoBase(26), agora: em(27) });
    expect(tardio.estado).toBe("escalonado");
    expect(tardio.podeFechar).toBe(false);
    expect(temMotivo(tardio, /circuit-breaker/)).toBe(true);

    const log = parseLog(
      [
        evDespacho(0),
        ev("inicio", 1),
        ev("escalonamento", 26, { destino: "coordenador", motivo: semRetorno.motivos.at(-1) }),
      ].map(formatarLog).join("\n"),
    );
    expect(log.ok).toBe(true);
  });

  it("tentativas esgotadas escalam ao revisor-chefe sem acordar Welder", () => {
    const r = avaliarCiclo({
      despacho: despachoBase({ tentativa: LIMITE_TENTATIVAS }),
      confirmacao: confirmacao(1),
      retorno: retornoBase(10, { resultado: "falhou", evidencias: [] }),
      agora: em(11),
    });
    expect(r.estado).toBe("escalonado");
    expect(r.destinoEscalonamento).toBe("revisor-chefe");
    expect(r.acordarWelder).toBe(false);
    expect(r.acordarDona).toBe(false);
  });

  it("item da lista de parada escala acordando quem autoriza", () => {
    const welder = avaliarCiclo({
      despacho: despachoBase({ itemParada: "producao" }),
      confirmacao: confirmacao(1),
      checkpoints: [checkpoint(9), checkpoint(17)],
      agora: em(26),
    });
    expect(welder.estado).toBe("escalonado");
    expect(welder.destinoEscalonamento).toBe("Welder");
    expect(welder.acordarWelder).toBe(true);
    const dona = avaliarCiclo({
      despacho: despachoBase({ itemParada: "politica-loja" }),
      confirmacao: confirmacao(1),
      retorno: retornoBase(10, { resultado: "bloqueado" }),
      agora: em(11),
    });
    expect(dona.destinoEscalonamento).toBe("dona");
    expect(dona.acordarDona).toBe(true);
    expect(dona.acordarWelder).toBe(false);
  });

  it("retorno sem evidência não fecha", () => {
    const r = avaliarCiclo({
      despacho: despachoBase(),
      confirmacao: confirmacao(1),
      checkpoints: [checkpoint(8)],
      retorno: retornoBase(12, { evidencias: [] }),
      agora: em(13),
    });
    expect(r.estado).toBe("escalonado");
    expect(r.podeFechar).toBe(false);
    expect(formatarLog(ev("retorno", 12, { evidencias: [] }))).toBeNull();
  });

  it("silêncio sem confirmação escala após o SLA e nunca aprova", () => {
    const r = avaliarCiclo({ despacho: despachoBase(), agora: em(SLA_CONFIRMACAO_MIN + 1) });
    expect(r.estado).toBe("escalonado");
    expect(r.podeFechar).toBe(false);
    expect(r.destinoEscalonamento).toBe("coordenador");
    expect(r.acordarWelder).toBe(false);
    expect(temMotivo(r, /silêncio não aprova/)).toBe(true);
    const comRetornoSemConfirmacao = avaliarCiclo({
      despacho: despachoBase(),
      retorno: retornoBase(3),
      agora: em(SLA_CONFIRMACAO_MIN + 1),
    });
    expect(comRetornoSemConfirmacao.podeFechar).toBe(false);
  });

  it("log inválido ou fora de sequência é rejeitado", () => {
    expect(parseLog(jsonl([evDespacho(0), evRetorno(5)])).ok).toBe(false);
    expect(parseLog(jsonl([ev("inicio", 0)])).ok).toBe(false);
  });

  it("entradas inválidas fecham em todas as funções", () => {
    expect(ttlParaPorte(null)).toBeNull();
    expect(validarDoR(null).podeDespachar).toBe(false);
    expect(decidirEscalonamento(null).destino).toBe("coordenador");
    expect(validarRetorno(null, null).podeFechar).toBe(false);
    expect(avaliarCiclo(null).podeDespachar).toBe(false);
    expect(formatarLog(null)).toBeNull();
    expect(parseLog(null).ok).toBe(false);
  });
});
