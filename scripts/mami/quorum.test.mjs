// #693: fixar relógio e commits para reproduzir os limites da janela e novos pushes.
import { describe, it, expect } from "vitest";
import {
  classificarCriticidade, avaliarQuorum, avaliarMerge,
  JANELA_QUORUM_MS, VOTOS_QUORUM, TOTAL_VOTANTES,
} from "./quorum.mjs";

const head = "ab".repeat(20);
const antigo = "cd".repeat(20);
const janelaInicio = "2026-02-28T12:00:00.000Z";
const agora = "2026-02-28T12:10:00.000Z";
const depois = "2026-02-28T12:10:00.001Z";
const implementador = { agente: "Ana", fornecedor: "Um" };
const chefe = { agente: "Bia", fornecedor: "Dois", head, em: agora, veredito: "aprova", bloqueantes: 0, importantes: 0 };
const primeiro = { agente: "Bia", fornecedor: "Dois", head, em: janelaInicio, veredito: "aprova" };
const segundo = { agente: "Caio", fornecedor: "Três", head, em: agora, veredito: "aprova" };
const regra = ajustes => avaliarQuorum({
  nivel: "regra-arquitetura", implementador, chefe, votos: [primeiro, segundo],
  head, janelaInicio, agora, ...ajustes,
});
const dispensado = avaliarQuorum({ nivel: "operacional" });

describe("Criticidade", () => {
  it.each(["src/app.ts", "docs/decisoes.md", "sub/AGENTS.md", "scripts/mamita/x"])(
    "dispensa operação simples em %s", arquivo => {
      const classe = classificarCriticidade({ arquivos: [arquivo], tipo: "conteúdo" });
      expect(classe).toEqual({ nivel: "operacional", exigeQuorum: false, motivos: [] });
      expect(avaliarQuorum(classe)).toMatchObject({ aprovado: true, estado: "dispensado" });
    });
  it.each([".github/workflows/a.yml", ".\\scripts\\mami\\x.mjs", "./docs/fluxo/a.md", "AGENTS.md", "CLAUDE.md",
    "agents.md", ".GitHub/workflows/ci.yml", "Scripts/mami/quorum.mjs", "scripts/mami", "docs/fluxo", ".github/workflows"])(
    "exige quórum para %s", arquivo => {
      expect(classificarCriticidade({ arquivos: ["src/a", arquivo] }).exigeQuorum).toBe(true);
    });
  it.each(["../AGENTS.md", "src/../AGENTS.md", "/scripts/mami/x.mjs", "scripts//mami/x.mjs",
    "src/./a.ts", "./", "./.", "AGENTS.md/", "src/"])("rejeita caminho inválido %s", arquivo => {
    expect(classificarCriticidade({ arquivos: [arquivo] }))
      .toMatchObject({ exigeQuorum: true, motivos: ["Caminho inválido."] });
  });
  it.each([{ rotulos: [" RÉGRA "] }, { rotulos: ["Arquitetura"] }, { tipo: "regra" },
    { tipo: "arquitetura" }, { tipo: "regra-arquitetura" }])("reconhece metadados %j", dados => {
    expect(classificarCriticidade({ arquivos: ["src/a"], ...dados }).exigeQuorum).toBe(true);
  });
  it.each([null, {}, { arquivos: [] }, { arquivos: [], tipo: "operacional" },
    { arquivos: [], rotulos: ["chore"] }, { arquivos: "src" }, { arquivos: [null] },
    { arquivos: [" "] }, { arquivos: ["a"], rotulos: [2] }, { arquivos: ["a"], tipo: false }])(
    "falha de modo conservador com %j", entrada => {
      const classe = classificarCriticidade(entrada);
      expect(classe).toMatchObject({ exigeQuorum: true, nivel: "regra-arquitetura" });
      expect(classe.motivos.length).toBeGreaterThan(0);
    });
});

describe("Quórum no head congelado", () => {
  it("aprova 2/3 nas duas bordas inclusivas dos dez minutos", () => {
    expect([VOTOS_QUORUM, TOTAL_VOTANTES, JANELA_QUORUM_MS]).toEqual([2, 3, 600000]);
    expect(regra({ head: head.toUpperCase() })).toEqual({
      head, estado: "aprovado", aprovado: true, motivos: [], votosValidos: 2, fornecedores: ["dois", "tres"],
    });
  });
  it("aceita Date, milissegundos e ISO com deslocamento", () => {
    expect(regra({ janelaInicio: new Date(janelaInicio), agora: Date.parse(agora),
      votos: [primeiro, { ...segundo, em: "2026-02-28T09:10:00-03:00" }] }).aprovado).toBe(true);
  });
  it("aceita a indicação booleana isolada e rejeita conflito", () => {
    expect(avaliarQuorum({ exigeQuorum: false })).toEqual(dispensado);
    expect(avaliarQuorum({ nivel: "operacional", head: null })).toEqual(dispensado);
    expect(regra({ nivel: undefined, exigeQuorum: true }).aprovado).toBe(true);
    expect(regra({ exigeQuorum: false }).estado).toBe("bloqueado");
  });
  it.each(["066a488", "", " ".repeat(40), "g".repeat(40), 123, false])(
    "rejeita head malformado não-nulo %j no caminho operacional", badHead => {
      for (const entrada of [{ nivel: "operacional", head: badHead }, { exigeQuorum: false, head: badHead }]) {
        expect(avaliarQuorum(entrada)).toMatchObject({
          aprovado: false, estado: "bloqueado", head: null, motivos: ["Head inválido."],
        });
      }
    });
  it("não soma o chefe automaticamente ao único voto", () => {
    expect(regra({ votos: [segundo] })).toMatchObject({ votosValidos: 1, aprovado: false, estado: "pendente" });
  });
  it.each([{ fornecedor: " Dóis " }, { fornecedor: " ÚM " }, { agente: "ana", fornecedor: "Um" },
    { head: antigo }, { em: depois }, { em: "2026-02-28T11:59:59.999Z" },
    { em: "2026-02-30T12:05:00Z" }, { fornecedor: "" }])(
    "desconsidera voto duplicado ou inelegível %j", ajuste => {
      expect(regra({ votos: [primeiro, { ...segundo, ...ajuste }] }))
        .toMatchObject({ votosValidos: 1, estado: "pendente", aprovado: false });
    });
  it("não antecipa voto futuro", () => {
    expect(regra({ agora: janelaInicio }).votosValidos).toBe(1);
  });
  it.each([
    { votos: [{ ...primeiro, fornecedor: "Três" }, { ...segundo, fornecedor: "Dois" }] },
    { votos: [primeiro, { ...primeiro, fornecedor: "Três" }, { ...segundo, fornecedor: "Dois" }] },
    { votos: [primeiro, segundo, { ...segundo, agente: " CÁIO ", fornecedor: "Quatro" }] },
  ])("bloqueia fornecedor divergente no mesmo head %j", ajuste => {
    expect(regra(ajuste).estado).toBe("bloqueado");
  });
  it("registra erro de divergência e mantém descarte quando implementador vota com outro fornecedor", () => {
    const comUmValido = regra({ votos: [primeiro, { ...segundo, agente: "ana" }] });
    expect(comUmValido).toMatchObject({
      aprovado: false, estado: "bloqueado", votosValidos: 1, fornecedores: ["dois"],
    });
    expect(comUmValido.motivos).toContain("Fornecedor divergente para ana.");

    const comDoisValidos = regra({
      votos: [primeiro, segundo, { ...segundo, agente: " ANA ", fornecedor: "Quatro" }],
    });
    expect(comDoisValidos).toMatchObject({
      aprovado: false, estado: "bloqueado", votosValidos: 2, fornecedores: ["dois", "tres"],
      motivos: ["Fornecedor divergente para ana."],
    });
  });
  it.each(["BLOQUEIA", " bloqueia ", "ok", null])("bloqueia veredito %s", veredito => {
    const voto = { ...segundo, agente: "Davi", fornecedor: "Quatro", veredito };
    expect(regra({ votos: [primeiro, segundo, voto] }).estado).toBe("bloqueado");
  });
  it.each(["Ana", "Davi"])("respeita veto de %s do fornecedor do implementador", agente => {
    const veto = { ...implementador, agente, head, em: agora, veredito: "bloqueia" };
    expect(regra({ votos: [primeiro, segundo, veto] }).estado).toBe("bloqueado");
  });
  it("normaliza aprovações e aceita o chefe no início da janela", () => {
    expect(regra({ chefe: { ...chefe, em: janelaInicio, veredito: " APROVA " },
      votos: [primeiro, { ...segundo, veredito: " APROVA " }] }).aprovado).toBe(true);
  });
  it("bloqueia chefe futuro mesmo com dois votos já emitidos", () => {
    expect(regra({ agora: janelaInicio, votos: [primeiro, { ...segundo, em: janelaInicio }] }).estado)
      .toBe("bloqueado");
  });
  it("bloqueia decisão tardia mesmo quando consultada após a janela", () => {
    expect(regra({ agora: depois, chefe: { ...chefe, em: depois } }).estado).toBe("bloqueado");
  });
  it.each([{ fornecedor: " ÚM " }, { agente: "ANA" }, { agente: " Russell " },
    { agente: "Russell (orquestrador)" }, { agente: "@russell" }, { agente: "🦊 Russell" },
    { agente: "russell-bot" }, { agente: "russell_bot" }, { agente: "bot_russell" },
    { agente: "RUSSELL_BOT" }, { agente: "russell2" }, { em: undefined },
    { em: "2026-02-28T11:59:59Z" }, { veredito: " BLOQUEIA " }, { veredito: "ok" },
    { bloqueantes: 1 }, { importantes: 1 }, { importantes: undefined }, { head: antigo }])(
    "bloqueia chefe inválido %j", ajuste => {
      expect(regra({ chefe: { ...chefe, ...ajuste } })).toMatchObject({ estado: "bloqueado", aprovado: false });
    });
  it("recusa russell_bot como chefe impedido sem bloquear palavra maior contendo russell", () => {
    const bloqueado = regra({ chefe: { ...chefe, agente: "russell_bot" } });
    expect(bloqueado).toMatchObject({ estado: "bloqueado", aprovado: false });
    expect(bloqueado.motivos).toContain("Chefe impedido.");
    for (const nome of ["Russellson", "Arussell"]) {
      expect(regra({ chefe: { ...chefe, agente: nome } })).toMatchObject({ estado: "aprovado", aprovado: true });
    }
  });
  it.each([{ nivel: undefined }, { nivel: "outro" }, { head: "f".repeat(39) },
    { head: "g".repeat(40) }, { chefe: [chefe] }, { implementador: "Ana" }, { votos: null },
    { agora: new Date(NaN) }, { agora: 0 }, { janelaInicio: "2026-02-30T12:00:00Z" },
    { agora: "2026-02-30T12:10:00Z" }])("bloqueia dados inválidos %j", ajuste => {
    expect(regra(ajuste).estado).toBe("bloqueado");
  });
  it("aguarda chefe e exige nova janela se faltar chefe ou voto após o prazo", () => {
    expect(regra({ chefe: null }).estado).toBe("pendente");
    for (const ajuste of [{ chefe: null }, { votos: [primeiro] }]) {
      const resultado = regra({ ...ajuste, agora: depois });
      expect(resultado).toMatchObject({ aprovado: false, estado: "bloqueado" });
      expect(resultado.motivos.join(" ")).toContain("abrir nova janela");
    }
    expect(regra({ agora: depois }).aprovado).toBe(true);
  });
  it("respeita veto válido mesmo com duas aprovações e ignora veto antigo", () => {
    const veto = { ...segundo, agente: "Davi", fornecedor: "Quatro", veredito: "bloqueia" };
    expect(regra({ votos: [primeiro, segundo, veto] }).estado).toBe("bloqueado");
    expect(regra({ votos: [primeiro, segundo, { ...veto, head: antigo }] }).aprovado).toBe(true);
  });
});

describe("Merge serializado em dev", () => {
  const merge = ajustes => avaliarMerge({
    pr: 42, head, ci: "verde", bloqueantes: 0, importantes: 0, quorum: dispensado,
    mergeEmAndamento: null, ...ajustes,
  });
  it("libera operacional verde 0/0 e regra aprovada no próprio PR", () => {
    expect(merge()).toEqual({ liberado: true, estado: "liberado", motivos: [] });
    expect(merge({ ci: "success", quorum: regra(), mergeEmAndamento: 42 }).liberado).toBe(true);
  });
  it("espera o outro PR atômico", () => {
    const resultado = merge({ mergeEmAndamento: 43 });
    expect(resultado.liberado).toBe(false);
    expect(resultado.motivos.join(" ")).toMatch(/um PR atômico por vez em dev/i);
  });
  it("confere head normalizado e bloqueia reaproveitamento após push", () => {
    expect(dispensado.head).toBeNull();
    expect(merge({ head: head.toUpperCase(), quorum: regra(), ci: " SUCCESS " }).liberado).toBe(true);
    for (const quorum of [regra(), avaliarQuorum({ nivel: "operacional", head })]) {
      expect(merge({ head: antigo, quorum }).estado).toBe("bloqueado");
    }
    expect(merge({ head: undefined, quorum: regra() }).estado).toBe("bloqueado");
  });
  it.each(["066a488", "", "g".repeat(40), 123])(
    "bloqueia head ou quorum.head malformado %j mesmo com quórum dispensado ou pendente", badHead => {
      const headRuim = merge({ head: badHead, quorum: dispensado });
      expect(headRuim).toMatchObject({ liberado: false, estado: "bloqueado" });
      expect(headRuim.motivos).toContain("Head inválido.");

      const headRuimPendente = merge({ head: badHead, quorum: regra({ votos: [] }) });
      expect(headRuimPendente).toMatchObject({ liberado: false, estado: "bloqueado" });
      expect(headRuimPendente.motivos).toContain("Head inválido.");

      for (const headMerge of [head, undefined, null]) {
        const quorumHeadRuim = merge({ head: headMerge, quorum: { ...dispensado, head: badHead } });
        expect(quorumHeadRuim).toMatchObject({ liberado: false, estado: "bloqueado" });
        expect(quorumHeadRuim.motivos).toContain("Head do quórum inválido.");
      }

      const quorumPendenteRuim = merge({ quorum: { ...regra({ votos: [] }), head: badHead } });
      expect(quorumPendenteRuim).toMatchObject({ liberado: false, estado: "bloqueado" });
      expect(quorumPendenteRuim.motivos).toContain("Head do quórum inválido.");
    });
  it.each([{ aprovado: true }, { ...dispensado, motivos: ["Falha"] },
    { ...regra(), motivos: undefined }, { ...regra(), motivos: ["Falha"] },
    { ...regra(), head: null }, { ...regra(), votosValidos: 0, fornecedores: [] },
    { ...regra(), votosValidos: 1 }, { ...regra(), votosValidos: 3 },
    { ...regra(), fornecedores: ["Dois", " DÓIS "] }, { ...regra(), fornecedores: ["Um", " "] },
    { ...regra(), fornecedores: null }])("recusa evidências inconsistentes %j", quorum => {
    expect(merge({ quorum }).estado).toBe("bloqueado");
  });
  it.each(["error", "cancelled", "timed_out", "action_required", "FAILURE", null, false,
    undefined, "desconhecido"])("bloqueia CI falho ou inválido %s", ci => {
    expect(merge({ ci }).estado).toBe("bloqueado");
  });
  it.each(["pending", "pendente", "in_progress", " QUEUED ", "amarelo"])("aguarda CI %s", ci => {
    expect(merge({ ci })).toMatchObject({ estado: "pendente", liberado: false });
  });
  it.each([{ ci: "failure" }, { ci: "vermelho" }, { bloqueantes: 1 }, { importantes: 1 },
    { bloqueantes: "0" }, { importantes: -1 }, { importantes: null }, { pr: 0 }, { pr: 1.5 },
    { mergeEmAndamento: undefined }, { quorum: null }, { quorum: { aprovado: 1 } },
    { quorum: regra({ chefe: {} }) }])("bloqueia merge com %j", ajustes => {
    expect(merge(ajustes)).toMatchObject({ liberado: false, estado: "bloqueado" });
  });
  it("propaga pendências da regra e prioriza falha de CI", () => {
    const quorum = regra({ votos: [] });
    expect(merge({ quorum })).toMatchObject({ liberado: false, estado: "pendente" });
    expect(merge({ quorum }).motivos).toEqual(expect.arrayContaining(quorum.motivos));
    expect(merge({ quorum, ci: "failure" }).estado).toBe("bloqueado");
  });
});
