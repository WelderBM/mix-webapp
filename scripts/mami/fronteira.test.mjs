import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LISTA_PARADA } from "./parada.mjs";
import {
  CATEGORIAS, STATUS_FRONTEIRA, VERSAO_FRONTEIRA, classificarCategoria,
  validarFronteira, montarPacoteAssincrono, formatarPacote, fallbackAprovacaoExpirada,
} from "./fronteira.mjs";

const agora = "2026-12-14T12:00:00Z";
const head = "ab".repeat(20);
const contexto = { agora, head };
const autorizacao = {
  quem: "Welder", tipo: "explicita", escopo: "producao", head,
  quando: "2026-12-14T10:00:00Z", expiraEm: "2026-12-14T13:00:00Z",
};
const pendencia = (id, categoria, prazo) => ({
  id, categoria, prazo, pergunta: "Prosseguir?", recomendacao: "Esperar", impactoSeEsperar: "Adia a entrega",
});
const tarefa = (id, ...dependeDe) => ({ id, categoria: "implementar", dependeDe });

describe("fronteira proposta (#692)", () => {
  it("congela a v1 e cobre cada parada exatamente uma vez", () => {
    expect(STATUS_FRONTEIRA).toBe("proposta");
    expect(VERSAO_FRONTEIRA).toBe(1);
    expect(Object.isFrozen(CATEGORIAS)).toBe(true);
    expect(CATEGORIAS.every(Object.isFrozen)).toBe(true);
    expect(validarFronteira()).toEqual({ ok: true, erros: [] });
    const itens = CATEGORIAS.map((c) => c.itemParada).filter((id) => id != null);
    expect(itens.sort()).toEqual(LISTA_PARADA.map((i) => i.id).sort());
    for (const c of CATEGORIAS) {
      expect(classificarCategoria(c.id)).toMatchObject({ classe: c.classe, conhecida: true });
    }
  });

  it("mantém as três tabelas em sincronia linha a linha", () => {
    const doc = readFileSync(new URL("../../docs/fluxo/fronteira-autonomo.md", import.meta.url), "utf8");
    const linhas = doc.match(/^\| `.*$/gm) ?? [];
    expect(linhas).toHaveLength(CATEGORIAS.length);
    expect(linhas).toEqual(CATEGORIAS.map(({ id, descricao, classe, itemParada }) =>
      `| \`${id}\` | ${descricao} | ${classe} | ${itemParada ?? "—"} |`));
  });

  it("barra categoria desconhecida ou inválida", () => {
    for (const id of ["nova", "constructor", "", null, 42, {}]) {
      expect(classificarCategoria(id)).toEqual({
        classe: "so-welder", conhecida: false, motivo: expect.stringMatching(/não classificada/),
      });
    }
  });

  it("detecta duplicidade, formato, classe, referência, autorizador e cobertura", () => {
    const primeira = CATEGORIAS[0];
    const alterar = (id, campos) => CATEGORIAS.map((c) => c.id === id ? { ...c, ...campos } : c);
    for (const lista of [
      null, [...CATEGORIAS, primeira], [...CATEGORIAS, null],
      alterar(primeira.id, { id: "id ruim" }), alterar(primeira.id, { classe: "livre" }),
      alterar(primeira.id, { itemParada: "inexistente" }),
      alterar("producao", { classe: "so-dona" }), alterar("politica-loja", { classe: "so-welder" }),
      alterar("publicar", { itemParada: "custo" }), alterar("custo", { itemParada: null }),
    ]) {
      expect(validarFronteira(lista).ok).toBe(false);
      expect(validarFronteira(lista).erros.length).toBeGreaterThan(0);
    }
  });
});

describe("pacote único (#692)", () => {
  it("separa responsáveis, marca desconhecida, ordena por instante e id e isola erros", () => {
    const entradas = [
      pendencia("a", "nova"), pendencia("z", "custo", agora),
      pendencia("b", "publicar", "2026-12-14T08:00:00-04:00"),
      pendencia("y", "producao", autorizacao.quando), pendencia("d", "politica-loja"),
    ];
    const p = montarPacoteAssincrono([...entradas, pendencia("a", "politica-loja"),
      pendencia("x", "triagem"), null, {}, pendencia("v", "custo", "2026-02-30T12:00:00Z")]);
    expect(p.total).toBe(5);
    expect(p.erros).toHaveLength(5);
    expect(p.grupos.welder.map((i) => i.id)).toEqual(["y", "b", "z", "a"]);
    expect(p.grupos.welder.at(-1).conhecida).toBe(false);
    expect(p.grupos.dona.map((i) => i.id)).toEqual(["d"]);
    expect(montarPacoteAssincrono(entradas.reverse()).grupos).toEqual(p.grupos);
  });

  it("formata a pinça, as três respostas e o vazio", () => {
    const md = formatarPacote(montarPacoteAssincrono([pendencia("d", "politica-loja"), pendencia("w", "custo")]));
    expect(md).toMatch(/### 1 Welder.*1\.1.*Prosseguir\?.*Esperar.*Adia a entrega.*### 2 Dona.*2\.1.*Prosseguir\?.*Esperar.*Adia a entrega/s);
    expect(formatarPacote(montarPacoteAssincrono([]))).toBe("sem pendências");
  });
});

describe("fallback (#692)", () => {
  it("caos com produção expirada preserva todas as frentes independentes", () => {
    const livres = Array.from({ length: 50 }, (_, i) => tarefa("livre-" + i));
    const r = fallbackAprovacaoExpirada([
      tarefa("fim", "meio"), tarefa("meio", "prod"),
      { id: "prod", itemParada: "producao", autorizacao: { ...autorizacao, expiraEm: agora } },
      ...livres,
    ], contexto);
    expect(r.executar).toEqual(livres.map((t) => t.id));
    expect(r.pacote).toEqual(["prod"]);
    expect(r.estacionar.map((t) => t.motivo)).toEqual([
      expect.stringMatching(/dependência/), expect.stringMatching(/dependência/), expect.stringMatching(/expirada/),
    ]);
    expect(r.estacionar.every((t) => t.estado === "estacionada-aguardando-pacote")).toBe(true);
  });

  it("isola ciclo, dependentes, ids ambíguos e referência ausente", () => {
    const r = fallbackAprovacaoExpirada([tarefa("a", "b"), tarefa("b", "a"), tarefa("c", "b"),
      tarefa("x"), tarefa("x"), tarefa(" "), tarefa("y", "x"), tarefa("livre")], contexto);
    expect(r.executar).toEqual(["livre"]);
    expect(r.estacionar.map((t) => t.id)).toEqual(["a", "b", "c", "y"]);
    expect(r.estacionar[0].motivo).toMatch(/ciclo/);
    expect(r.erros).toHaveLength(3);
    expect(r.pacote).toEqual([]);
  });

  it("silêncio estaciona e só a dona recebe política da loja", () => {
    const entradas = [pendencia("w", "publicar"), pendencia("d", "politica-loja"), pendencia("p", "producao")];
    const r = fallbackAprovacaoExpirada(entradas, contexto);
    expect(r.executar).toEqual([]);
    expect(r.pacote).toEqual(["w", "d", "p"]);
    const { grupos } = montarPacoteAssincrono(entradas.filter((p) => r.pacote.includes(p.id)));
    expect(grupos.dona.map((p) => p.id)).toEqual(["d"]);
    expect(grupos.welder.map((p) => p.id)).toEqual(["p", "w"]);
  });

  it("exige instante, escopo, autorizador e head corretos e libera em ordem", () => {
    const prod = { id: "p", categoria: "producao", autorizacao };
    const publicar = { id: "w", categoria: "publicar", autorizacao: { ...autorizacao, escopo: "publicar" } };
    expect(fallbackAprovacaoExpirada([prod, publicar], { head }).executar).toEqual([]);
    expect(fallbackAprovacaoExpirada([prod, publicar], { agora, head: "c".repeat(40) }).executar).toEqual([]);
    expect(fallbackAprovacaoExpirada([tarefa("fim", "p"), prod, publicar], contexto).executar).toEqual(["p", "w", "fim"]);
    expect(fallbackAprovacaoExpirada([
      { ...prod, categoria: "implementar", itemParada: "producao" },
      { ...publicar, categoria: "nova" }, { id: "x", categoria: "publicar", autorizacao },
      { id: "d", categoria: "politica-loja", autorizacao: { ...autorizacao, escopo: "politica-loja" } },
    ], contexto).executar).toEqual([]);
  });
});
