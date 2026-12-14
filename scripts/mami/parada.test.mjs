import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  LISTA_PARADA,
  VERSAO_LISTA_PARADA,
  avaliarAutorizacao,
  despacharFila,
  itemParada,
} from "./parada.mjs";

const ids = ["producao", "arquivo-restrito", "secret-permissao", "custo", "politica-loja"];
const head = "ab".repeat(20);
const agora = "2026-06-01T12:00:00Z";
const contexto = { head, agora };
const futuro = "2026-06-01T13:00:00Z";
const registro = {
  tipo: "explicita",
  quem: "Welder",
  quando: "2026-06-01T10:00:00Z",
  escopo: "producao",
  head,
};

describe("lista de parada (#674)", () => {
  it("congela a lista v1 e cada regra", () => {
    expect(VERSAO_LISTA_PARADA).toBe(1);
    expect(LISTA_PARADA.map((item) => item.id)).toEqual(ids);
    expect(Object.isFrozen(LISTA_PARADA)).toBe(true);
    for (const item of LISTA_PARADA) {
      expect(Object.isFrozen(item)).toBe(true);
      expect(itemParada(item.id)).toBe(item);
    }
    expect(itemParada(1)).toBeNull();
    expect(itemParada("outro")).toBeNull();
  });

  it("mantém a tabela da seção 21 em sincronia com as regras", () => {
    const manual = readFileSync(new URL("../../docs/fluxo/manual-do-agente.md", import.meta.url), "utf8");
    const secao = manual.split(/^## 21\. /m)[1].split(/^## /m)[0];
    expect(secao).toContain("### Lista de parada (v" + VERSAO_LISTA_PARADA + ", #674)");
    expect(secao).toMatch(/silêncio\/timeout/i);
    const lista = secao.split(/^### Lista de parada /m)[1].split(/^### /m)[0];
    expect(lista.match(/^\|\s*\d+\s*\|/gm) ?? []).toHaveLength(LISTA_PARADA.length);
    for (const { id, descricao, quemAutoriza, exigeHead } of LISTA_PARADA) {
      expect(secao).toContain(`| \`${id}\` | ${descricao} | ${quemAutoriza} | ${exigeHead ? "Sim" : "Não"} |`);
    }
  });
});

describe("avaliarAutorizacao", () => {
  it.each(ids)("silêncio e timeout nunca liberam %s", (id) => {
    for (const ausencia of [null, undefined, "sim"]) {
      expect(avaliarAutorizacao(id, ausencia, contexto)).toMatchObject({
        autorizado: false, estado: "parado", item: id, motivo: expect.stringContaining("silêncio"),
      });
    }
    for (const tipo of ["timeout", "silencio", "expirada"]) {
      const quem = itemParada(id).quemAutoriza;
      const resultado = avaliarAutorizacao(id, { ...registro, quem, escopo: id, tipo }, contexto);
      expect(resultado).toMatchObject({
        autorizado: false, estado: "parado", motivo: expect.stringContaining(tipo),
      });
    }
  });

  it("libera produção no SHA exato", () => {
    const valido = { ...registro, quem: " WELDER ", head: head.toUpperCase() };
    expect(avaliarAutorizacao("producao", valido, contexto)).toEqual({
      autorizado: true, estado: "autorizado", item: "producao", motivo: null,
    });
  });

  it.each(["dona", "Mãe do Welder", "mae-do-welder"])("aceita a política autorizada por %s", (quem) => {
    const politica = { tipo: "explicita", quem, quando: registro.quando, escopo: "politica-loja", expiraEm: futuro };
    expect(avaliarAutorizacao("politica-loja", politica, { agora: new Date(agora) }).autorizado).toBe(true);
  });

  it.each([
    [{ quem: "dona" }, /quem/],
    [{ quem: " " }, /quem/],
    [{ escopo: "custo" }, /escopo/],
    [{ head: "c".repeat(40) }, /head/],
    [{ head: "abc" }, /head/],
    [{ quando: futuro }, /quando/],
    [{ quando: "2026-02-30T10:00:00Z" }, /quando/],
    [{ quando: "2026-05-30" }, /quando/],
    [{ quando: "2026-05-30T10:00:00" }, /quando/],
    [{ quando: "2026-05-30T10:00:00-0300" }, /quando/],
    [{ expiraEm: agora }, /expir/],
    [{ expiraEm: "inválido" }, /expir/],
  ])("para produção com registro inválido %j", (alteracao, motivo) => {
    expect(avaliarAutorizacao("producao", { ...registro, ...alteracao }, contexto)).toMatchObject({
      autorizado: false, estado: "parado", motivo: expect.stringMatching(motivo),
    });
  });

  it.each(["tipo", "quem", "quando", "escopo", "head"])("recusa produção sem %s mesmo com prazo", (campo) => {
    const incompleto = { ...registro, expiraEm: futuro };
    delete incompleto[campo];
    expect(avaliarAutorizacao("producao", incompleto, contexto)).toMatchObject({
      autorizado: false, estado: "parado", motivo: expect.stringContaining(campo),
    });
  });

  it("exige vínculo e confere até o head opcional", () => {
    const custo = { tipo: "explicita", quem: "Welder", quando: registro.quando, escopo: "custo" };
    expect(avaliarAutorizacao("custo", custo, contexto).motivo).toContain("sem vínculo");
    const comHead = { ...custo, head, expiraEm: futuro };
    for (const atual of [undefined, "c".repeat(40)]) {
      expect(avaliarAutorizacao("custo", comHead, { agora, head: atual }).motivo).toContain("head");
    }
    expect(avaliarAutorizacao("custo", comHead, contexto).autorizado).toBe(true);
  });

  it("recusa item desconhecido e relógio inválido", () => {
    expect(avaliarAutorizacao("outro", registro, contexto)).toMatchObject({
      autorizado: false, estado: "parado", item: null, motivo: expect.stringContaining("desconhecido"),
    });
    expect(avaliarAutorizacao("producao", registro, { head, agora: new Date(NaN) }).motivo).toContain("agora");
  });
});

describe("despacharFila", () => {
  it("caos #674: expiram as cinco autorizações e só as tarefas normais executam até o fim", () => {
    const restritas = LISTA_PARADA.map(({ id, quemAutoriza }) => ({
      id,
      itemParada: id,
      autorizacao: { ...registro, quem: quemAutoriza, escopo: id, expiraEm: "2026-06-01T11:00:00Z" },
    }));
    // Antes da expiração, nenhuma outra condição impede a execução.
    const antes = { head, agora: "2026-06-01T10:30:00Z" };
    for (const tarefa of restritas) {
      expect(avaliarAutorizacao(tarefa.id, tarefa.autorizacao, antes).autorizado).toBe(true);
    }
    const fila = [
      restritas[0], { id: "a" }, restritas[1], restritas[2],
      { id: "b" }, restritas[3], restritas[4], { id: "fim" },
    ];
    const executar = vi.fn();
    const resultado = despacharFila(fila, contexto, executar);
    expect(executar.mock.calls.map(([tarefa]) => tarefa.id)).toEqual(["a", "b", "fim"]);
    expect(resultado).toEqual({
      executadas: ["a", "b", "fim"],
      paradas: ids.map((id) => ({ id, item: id, motivo: expect.stringMatching(/expirada/) })),
      falhas: [],
    });
  });

  it("isola falha do executor e tarefa sem id, depois executa a autorizada", () => {
    const executar = vi.fn().mockImplementationOnce(() => { throw new Error("falhou"); });
    const fila = [{ id: "a" }, { id: " " }, { id: "b", itemParada: "producao", autorizacao: registro }];
    expect(despacharFila(fila, contexto, executar)).toEqual({
      executadas: ["b"],
      paradas: [{ id: null, item: null, motivo: expect.stringContaining("id") }],
      falhas: [{ id: "a", erro: "falhou" }],
    });
    expect(executar).toHaveBeenCalledTimes(2);
    expect(() => despacharFila(null, contexto, executar)).toThrow(TypeError);
  });
});
