import { describe, expect, it } from "vitest";
import {
  avaliarAgente, calcularTravessao, executarCli, ORDEM_CORTE, planejarDegradacao,
  podeDespachar, taxaConsumo, transicionar,
} from "./travessao.mjs";

const agora = "2026-12-13T12:00:00Z";
const reset = "2026-12-13T13:00:00Z";
const semanalResetEm = "2026-12-20T12:00:00Z";
const base = { agora, semanalResetEm, semanalRestantePct: 90, conversaoPpSemanalPorJanela: 15 };
const leitura = {
  agente: "Codex", janela5h: { restantePct: 45, resetEm: reset },
  semanal: { restantePct: 58, resetEm: semanalResetEm },
  conversaoPpSemanalPorJanela: 10, janelasAteResetSemanal: 10, taxaConsumoPctPorHora: 12,
};
const avaliar = (restantePct, extras = {}) => avaliarAgente({
  ...leitura, janela5h: { restantePct, resetEm: reset }, ...extras,
}, { agora });
const comum = { id: "fila", prioridade: "P2" };
const urgente = { id: "urgente", prioridade: "P0" };
const rodando = { estado: "rodando", prioridade: "P1" };

describe("piso e ritmo de consumo", () => {
  it("distribui por 21 janelas e permite usa-ou-perde perto do reset", () => {
    const piso = calcularTravessao(base);
    expect(piso.janelasAteReset).toBe(21);
    expect(piso.pisoPct).toBeCloseTo(71.43);
    expect(piso.orcamentoPpPorJanela).toBeCloseTo(4.29);
    expect(calcularTravessao({ ...base, semanalRestantePct: 63,
      semanalResetEm: "2026-12-13T23:00:00Z", conversaoPpSemanalPorJanela: 9 }).pisoPct).toBe(0);
  });

  it("recusa valores inválidos, datas normalizadas e instantes sem fuso", () => {
    for (const entrada of [null, 1, {}, ...[
      { semanalRestantePct: 101 }, { reservaSemanalPct: -1 }, { janelasPorDia: 0 },
      { conversaoPpSemanalPorJanela: 0 }, { janelasAteResetSemanal: -2 },
      { semanalResetEm: agora }, { semanalResetEm: "2027-02-30T12:00:00Z" },
      { agora: "2026-12-13T12:00:00" }, { agora: new Date(NaN) },
    ].map((v) => ({ ...base, ...v }))]) {
      expect(calcularTravessao(entrada)).toMatchObject({ ok: false, pisoPct: null });
    }
    for (const extras of [{ agente: " " }, { conversaoPpSemanalPorJanela: -1 },
      { semanal: { restantePct: 30, resetEm: agora } },
      { janela5h: { restantePct: 20, resetEm: "2026-12-13T11:59:00Z" } }]) {
      expect(avaliar(45, extras).estado).toBe("desconhecido");
    }
    expect(avaliar(-1).estado).toBe("desconhecido");
    expect(avaliarAgente(null, { agora }).motivos.length).toBeGreaterThan(0);
  });

  it("isola o trecho depois da última subida e exclui o futuro", () => {
    const pontos = [
      { em: "2026-12-13T10:00:00Z", restante5hPct: 20 },
      { em: "2026-12-13T08:30:00-03:00", restante5hPct: 99 },
      { em: new Date(agora), restante5hPct: 93 },
      { em: reset, restante5hPct: 10 },
    ];
    expect(taxaConsumo(pontos, agora)).toMatchObject({ ok: true, amostrasUsadas: 2, pctPorHora: 12 });
    expect(taxaConsumo(pontos.slice(0, 2), agora)).toMatchObject({ ok: false, amostrasUsadas: 1 });
    expect(taxaConsumo([pontos[2], pontos[2]], agora).pctPorHora).toBeNull();
    expect(avaliar(45, { taxaConsumoPctPorHora: undefined, amostras: pontos }).estado).toBe("recuperacao");
  });
});

describe("projeção e despacho", () => {
  it("inclui os limites de 15 e 5 minutos e bloqueia no piso ou na reserva semanal", () => {
    expect(avaliar(45)).toMatchObject({ estado: "recuperacao", pisoPct: 42,
      projecao: { minutosAteCruzamento: 15, restanteNoReset5hPct: 33,
        gastoSemanalProjetadoPorJanelaPp: 6, cruzaPisoEm: "2026-12-13T12:15:00.000Z" } });
    expect(avaliar(43).estado).toBe("alerta");
    expect(transicionar(avaliar(45), avaliar(43), { agora }).log[0]).toContain("travessao-alerta");
    for (const saldo of [42, 31, 26]) expect(avaliar(saldo).estado).toBe("bloqueado");
    expect(avaliar(100, { reservaSemanalPct: 58 }).estado).toBe("bloqueado");
  });

  it("preserva a projeção distante e ignora cruzamento exatamente no reset", () => {
    const distante = avaliar(48);
    expect(distante.estado).toBe("livre");
    expect(distante.projecao.minutosAteCruzamento).toBe(30);
    expect(podeDespachar(comum, distante).permitido).toBe(false);
    expect(avaliar(54).projecao.cruzaPisoEm).toBeNull();
    expect(podeDespachar({ ...comum, custoEstimadoPct: 1 }, avaliar(54)).permitido).toBe(false);
    expect(podeDespachar(comum, avaliar(54)).permitido).toBe(true);
  });

  it("protege o agente com piso zero e distingue taxa zero de taxa ausente", () => {
    const extras = { janelasAteResetSemanal: 1 };
    expect(avaliar(1, extras).estado).toBe("alerta");
    expect(avaliar(0, extras).estado).toBe("bloqueado");
    expect(avaliar(43, { taxaConsumoPctPorHora: 0 }).estado).toBe("livre");
    const semTaxa = avaliar(44, { taxaConsumoPctPorHora: null });
    expect(semTaxa.estado).toBe("recuperacao");
    expect(semTaxa.motivos).toContain("sem taxa de consumo: projeção indisponível");
    expect(Object.values(semTaxa.projecao).every((v) => v === null)).toBe(true);
    expect(avaliar(45, { taxaConsumoPctPorHora: null }).estado).toBe("livre");
  });

  it("impede gasto essencial abaixo do piso e aceita apenas retomada gratuita no bloqueio", () => {
    expect(podeDespachar({ ...urgente, custoEstimadoPct: 4 }, avaliar(45)).permitido).toBe(false);
    expect(podeDespachar(urgente, avaliar(42)).motivo).toContain(avaliar(42).reset5hEm);
    const retomar = { ...urgente, tipo: "retomada" };
    expect(podeDespachar(retomar, avaliar(31)).permitido).toBe(true);
    expect(podeDespachar({ ...retomar, custoEstimadoPct: 1 }, avaliar(31)).permitido).toBe(false);
    for (const tarefa of [null, { ...comum, id: "" }, { ...comum, prioridade: "P4" },
      { ...comum, custoEstimadoPct: -1 }]) expect(podeDespachar(tarefa, avaliar(90)).permitido).toBe(false);
  });

  it("mantém continuidade essencial com alerta em leitura desconhecida", () => {
    const ruim = avaliar(101);
    expect(podeDespachar(comum, ruim)).toMatchObject({ permitido: false, motivo: expect.stringContaining("desconhecido") });
    expect(podeDespachar({ ...comum, essencial: true }, ruim)).toMatchObject({
      permitido: true, motivo: expect.stringContaining("alerta"),
    });
  });
});

describe("regulação", () => {
  it("corta antes da violação e retoma automaticamente após o reset", () => {
    const atual = avaliar(45);
    expect(atual.margemPp).toBeGreaterThan(0);
    expect(atual.projecao.restanteNoReset5hPct).toBeLessThan(atual.pisoPct);
    const tarefas = [urgente, comum, { ...rodando, id: "principal" },
      { ...rodando, id: "extra", tipo: "revisao-extra" },
      { ...comum, id: "docs", tipo: "documentacao" },
      { ...rodando, id: "paralela", prioridade: "P3" }];
    expect(planejarDegradacao(tarefas, atual).map(({ id, ordem, acao }) => [id, ordem, acao])).toEqual([
      ["extra", 1, "pausar"], ["docs", 2, "cancelar-despacho"], ["fila", 3, "cancelar-despacho"],
      ["paralela", 4, "pausar"], ["principal", 5, "degradar-effort"], ["urgente", null, "manter"],
    ]);
    expect(podeDespachar(comum, atual).permitido).toBe(false);
    expect(podeDespachar({ ...urgente, custoEstimadoPct: 3 }, atual).permitido).toBe(true);
    const depois = avaliarAgente({ ...leitura, janela5h: {
      restantePct: 100, resetEm: "2026-12-13T18:00:00Z",
    } }, { agora: reset });
    const volta = transicionar(atual, depois, { agora: reset });
    expect(volta.estado).toBe("livre");
    expect(volta.eventos[0]).toMatchObject({ tipo: "retomada-automatica", motivo: "reset-janela" });
    expect(volta.log).toEqual(["[travessao] retomada-automatica agente=Codex de=recuperacao para=livre motivo=reset-janela em=2026-12-13T13:00:00.000Z"]);
    expect(transicionar(volta, depois, { agora: reset }).eventos).toEqual([]);
  });

  it("ordena por prioridade e id, com inválidas antes de P3", () => {
    const tarefas = [null, ...["b", "a", "c", "d"].map((id, i) => ({
      ...rodando, id, prioridade: ["P2", "P2", "P3", "P1"][i],
    }))];
    const plano = planejarDegradacao(tarefas, avaliar(43));
    expect(plano.map((a) => a.id)).toEqual([null, "c", "a", "b", "d"]);
    expect(plano[0]).toMatchObject({ ordem: 0, acao: "cancelar-despacho" });
    expect(plano.slice(1).every((a) => a.ordem === 4 && a.acao === "pausar")).toBe(true);
    expect(planejarDegradacao(tarefas.reverse(), avaliar(43))).toEqual(plano);
    expect(() => planejarDegradacao(null, avaliar(43))).toThrow(TypeError);
    expect(Object.isFrozen(ORDEM_CORTE) && ORDEM_CORTE.every(Object.isFrozen)).toBe(true);
  });

  it("retém abaixo de dois pontos e libera no limite mesmo sem reset", () => {
    const anterior = avaliar(43);
    const lenta = { taxaConsumoPctPorHora: 0 };
    expect(transicionar(anterior, avaliar(43, lenta), { agora })).toEqual({
      estado: "recuperacao", eventos: [], log: [],
    });
    expect(transicionar(anterior, avaliar(44, lenta), { agora }).eventos[0].motivo).toBe("margem-restaurada");
  });

  it("CLI usa o estado efetivo para decidir e distingue erro de bloqueio", () => {
    const executar = (dados) => executarCli(["avaliar"], JSON.stringify({ agora, ...dados }));
    expect(executar({ leitura }).codigo).toBe(2);
    expect(executar({ leitura: { ...leitura, taxaConsumoPctPorHora: 0 } }).codigo).toBe(0);
    const retida = executarCli(["avaliar", "--file", "leitura.json"], JSON.stringify({
      agora, anterior: { estado: "alerta" }, tarefas: [comum],
      leitura: { ...leitura, janela5h: { restantePct: 43, resetEm: reset }, taxaConsumoPctPorHora: 0 },
    }));
    expect(retida.codigo).toBe(2);
    expect(retida.saida.despachos[0].permitido).toBe(false);
    expect(retida.saida.degradacao[0].acao).toBe("cancelar-despacho");
    for (const erro of [executar({}), executarCli(["avaliar"], "{"), executarCli(["outro"], "{}")]) {
      expect(erro).toMatchObject({ codigo: 1, saida: { ok: false } });
    }
  });
});
