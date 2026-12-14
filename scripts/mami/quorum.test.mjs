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
const chefe = { agente: "Bia", fornecedor: "Dois", head, bloqueantes: 0, importantes: 0 };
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
  it.each([".github/workflows/a.yml", ".\\scripts\\mami\\x.mjs", "./docs/fluxo/a.md", "AGENTS.md", "CLAUDE.md"])(
    "exige quórum para %s", arquivo => {
      expect(classificarCriticidade({ arquivos: ["src/a", arquivo] }).exigeQuorum).toBe(true);
    });
  it.each([{ rotulos: [" RÉGRA "] }, { rotulos: ["Arquitetura"] }, { tipo: "regra" },
    { tipo: "arquitetura" }, { tipo: "regra-arquitetura" }])("reconhece metadados %j", dados => {
    expect(classificarCriticidade({ arquivos: ["src/a"], ...dados }).exigeQuorum).toBe(true);
  });
  it.each([null, {}, { arquivos: [] }, { arquivos: "src" }, { arquivos: [null] },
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
      estado: "aprovado", aprovado: true, motivos: [], votosValidos: 2, fornecedores: ["dois", "tres"],
    });
  });
  it("aceita Date, milissegundos e ISO com deslocamento", () => {
    expect(regra({ janelaInicio: new Date(janelaInicio), agora: Date.parse(agora),
      votos: [primeiro, { ...segundo, em: "2026-02-28T09:10:00-03:00" }] }).aprovado).toBe(true);
  });
  it("aceita a indicação booleana isolada e rejeita conflito", () => {
    expect(avaliarQuorum({ exigeQuorum: false })).toEqual(dispensado);
    expect(regra({ nivel: undefined, exigeQuorum: true }).aprovado).toBe(true);
    expect(regra({ exigeQuorum: false }).estado).toBe("bloqueado");
  });
  it("não soma o chefe automaticamente ao único voto", () => {
    expect(regra({ votos: [segundo] })).toMatchObject({ votosValidos: 1, aprovado: false, estado: "pendente" });
  });
  it.each([{ fornecedor: " Dóis " }, { agente: "BÍA" }, { agente: "ana" },
    { head: antigo }, { em: depois }, { em: "2026-02-28T11:59:59.999Z" },
    { em: "2026-02-30T12:05:00Z" }, { veredito: "ok" }, { fornecedor: "" }])(
    "desconsidera voto duplicado ou inelegível %j", ajuste => {
      expect(regra({ votos: [primeiro, { ...segundo, ...ajuste }] }))
        .toMatchObject({ votosValidos: 1, estado: "pendente", aprovado: false });
    });
  it("não antecipa voto futuro", () => {
    expect(regra({ agora: janelaInicio }).votosValidos).toBe(1);
  });
  it("encontra o par independente mesmo com duplicatas cruzadas", () => {
    expect(regra({ votos: [primeiro, { ...primeiro, fornecedor: "Três" },
      { ...segundo, fornecedor: "Dois" }] }).votosValidos).toBe(2);
  });
  it.each([{ fornecedor: " ÚM " }, { agente: "ANA" }, { agente: " Russell " },
    { bloqueantes: 1 }, { importantes: 1 }, { importantes: undefined }, { head: antigo }])(
    "bloqueia chefe inválido %j", ajuste => {
      expect(regra({ chefe: { ...chefe, ...ajuste } })).toMatchObject({ estado: "bloqueado", aprovado: false });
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
    pr: 42, ci: "verde", bloqueantes: 0, importantes: 0, quorum: dispensado,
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
  it.each(["pending", undefined, "desconhecido"])("aguarda CI %s", ci => {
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
