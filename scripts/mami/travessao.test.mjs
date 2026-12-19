import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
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
  semanal: { restantePct: 52.5, resetEm: semanalResetEm },
  conversaoPpSemanalPorJanela: 10, janelasAteResetSemanal: 10, taxaConsumoPctPorHora: 12,
};
// Saldo inicial 58 menos o consumo de 5h convertido em p.p. semanais.
const comSaldo = (restantePct, extras = {}) => ({
  ...leitura,
  semanal: { restantePct: 58 - (100 - restantePct) * 0.1, resetEm: semanalResetEm },
  janela5h: { restantePct, resetEm: reset }, ...extras,
});
const avaliar = (restantePct, extras) => avaliarAgente(comSaldo(restantePct, extras), { agora });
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
    expect(avaliar(43)).toMatchObject({ estado: "alerta", pisoPct: 42, projecao: { minutosAteCruzamento: 5 } });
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
    const semTaxa = avaliar(44, { taxaConsumoPctPorHora: undefined });
    expect(semTaxa.estado).toBe("recuperacao");
    expect(semTaxa.motivos).toContain("sem taxa de consumo: projeção indisponível");
    expect(Object.values(semTaxa.projecao).every((v) => v === null)).toBe(true);
    expect(avaliar(45, { taxaConsumoPctPorHora: undefined }).estado).toBe("livre");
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
    const livre = avaliar(43, lenta);
    for (const estado of ["bloqueado", "alerta", "desconhecido"]) {
      const retida = transicionar({ estado }, livre, { agora });
      expect(retida.estado).toBe("recuperacao");
      expect(retida.eventos[0]).toMatchObject({ de: estado, para: "recuperacao",
        tipo: "travessao-recuperacao", motivo: expect.stringContaining("histerese") });
      expect(retida.log[0]).toContain("histerese");
      expect(transicionar(retida, livre, { agora })).toEqual({ estado: "recuperacao", eventos: [], log: [] });
    }
    for (const previo of [null, livre, { estado: "lixo" }]) {
      expect(transicionar(previo, livre, { agora })).toEqual({ estado: "livre", eventos: [], log: [] });
    }
    expect(transicionar(anterior, avaliar(44, lenta), { agora }).eventos[0].motivo).toBe("margem-restaurada");
  });

  it("CLI usa o estado efetivo para decidir e distingue erro de bloqueio", () => {
    const executar = (dados) => executarCli(["avaliar"], JSON.stringify({ agora, ...dados }));
    expect(executar({ leitura }).codigo).toBe(2);
    expect(executar({ leitura: { ...leitura, taxaConsumoPctPorHora: 0 } }).codigo).toBe(0);
    const retida = executarCli(["avaliar", "--file", "leitura.json"], JSON.stringify({
      agora, anterior: { estado: "alerta" }, tarefas: [comum],
      leitura: comSaldo(43, { taxaConsumoPctPorHora: 0 }),
    }));
    expect(retida.codigo).toBe(2);
    expect(retida.saida.despachos[0].permitido).toBe(false);
    expect(retida.saida.degradacao[0].acao).toBe("cancelar-despacho");
    for (const erro of [executar({}), executarCli(["avaliar"], "{"), executarCli(["outro"], "{}")]) {
      expect(erro).toMatchObject({ codigo: 1, saida: { ok: false } });
    }
  });
});

describe("saldo semanal e precisão", () => {
  it("desconta a reserva no cálculo isolado e bloqueia pelo saldo real", () => {
    expect(calcularTravessao({ ...base, reservaSemanalPct: 27 }).pisoPct).toBe(80);
    expect(avaliar(50, { janelasAteResetSemanal: 1, reservaSemanalPct: 53 }))
      .toMatchObject({ estado: "bloqueado", motivos: ["reserva semanal atingida"] });
  });

  it("ancora saldo e janelas no início das 5h sem alterar a validade semanal", () => {
    const dados = (restantePct, saldo) => ({
      agente: "Codex", conversaoPpSemanalPorJanela: 10, janelasPorDia: 3,
      janela5h: { restantePct, resetEm: reset },
      semanal: { restantePct: saldo, resetEm: "2026-12-13T20:00:00Z" },
    });
    const inicio = avaliarAgente(dados(100, 10), { agora: "2026-12-13T08:00:00Z" });
    const atual = dados(40, 4);
    for (const resultado of [inicio, avaliarAgente(atual, { agora })]) {
      expect(resultado).toMatchObject({ semanalEfetivoPct: 10, pisoPct: 33.33 });
    }
    atual.semanal.resetEm = agora;
    expect(avaliarAgente(atual, { agora }).estado).toBe("desconhecido");
  });

  it("ignora erro decimal no cruzamento exatamente no reset", () => {
    const resultado = avaliar(42.3, {
      janela5h: { restantePct: 42.3, resetEm: "2026-12-13T15:00:00Z" }, taxaConsumoPctPorHora: 0.1,
    });
    expect(resultado).toMatchObject({ estado: "livre", pisoPct: 42, projecao: { cruzaPisoEm: null } });
  });

  it("mantém o piso na última janela e nas 21 janelas do Codex", () => {
    for (const [inicial, conversao, janelas, piso] of [[10, 10, 1, 0], [90, 15, 21, 71.43]]) {
      for (const restante of [100, janelas === 1 ? 50 : 75]) {
        const resultado = avaliar(restante, {
          semanal: { restantePct: inicial - (100 - restante) * conversao / 100, resetEm: semanalResetEm },
          conversaoPpSemanalPorJanela: conversao, janelasAteResetSemanal: janelas,
        });
        expect(resultado).toMatchObject({ semanalEfetivoPct: inicial, pisoPct: piso, estado: "livre" });
      }
    }
    expect(avaliar(50, { semanal: { ...leitura.semanal, restantePct: 99 } }).semanalEfetivoPct).toBe(100);
  });

  it("nega P2 sem custo mesmo com projeção limitada a zero ou arredondada ao piso", () => {
    for (const atual of [avaliar(6, { janelasAteResetSemanal: 1 }), avaliar(53.999)]) {
      expect(atual.estado).toBe("livre");
      expect(atual.projecao.restanteNoReset5hPct).toBe(atual.pisoPct);
      expect(typeof atual.projecao.cruzaPisoEm).toBe("string");
      expect(podeDespachar(comum, atual).permitido).toBe(false);
    }
    expect(avaliar(6, { janelasAteResetSemanal: 1 })).toMatchObject({
      pisoPct: 0, projecao: { minutosAteCruzamento: 30 },
    });
  });

  it("arredonda a saída sem antecipar o alerta", () => {
    expect(avaliar(43, { taxaConsumoPctPorHora: 11.993 })).toMatchObject({
      estado: "recuperacao", projecao: { minutosAteCruzamento: 5, gastoSemanalProjetadoPorJanelaPp: 6 },
    });
  });

  it("mantém o maior saldo por instante nas duas ordens", () => {
    const pontos = [80, 90].map((restante5hPct) => ({ em: "2026-12-13T11:00:00Z", restante5hPct }));
    pontos.push({ em: agora, restante5hPct: 70 });
    for (const lista of [pontos, [...pontos].reverse()]) {
      expect(taxaConsumo(lista, agora)).toMatchObject({ amostrasUsadas: 2, pctPorHora: 20 });
    }
  });
});

describe("validação e continuidade", () => {
  it("aceita ausência de lidoEm e idade até o limite inclusive", () => {
    const limite = "2026-12-13T11:45:00Z";
    for (const dados of [leitura, { ...leitura, lidoEm: limite }, { ...leitura, lidoEm: new Date(agora) }]) {
      expect(avaliarAgente(dados, { agora }).estado).toBe("recuperacao");
    }
    for (const lidoEm of ["2026-12-13T11:44:59Z", reset, "inválido", null]) {
      const atual = avaliar(45, { lidoEm });
      expect(atual.estado).toBe("desconhecido");
      expect(atual.motivos[0]).toContain("leitura");
    }
    const cli = executarCli(["avaliar"], JSON.stringify({ agora, idadeMaximaLeituraMin: 14,
      leitura: { ...leitura, lidoEm: limite } }));
    expect(cli.saida.avaliacao).toMatchObject({ estado: "desconhecido", motivos: ["leitura velha"] });
  });

  it("recusa nulos numéricos, taxa inválida e amostras fora de array", () => {
    expect(calcularTravessao({ ...base, janelasAteResetSemanal: null }).ok).toBe(false);
    for (const campo of ["janelasPorDia", "reservaSemanalPct", "janelasAteResetSemanal", "taxaConsumoPctPorHora"]) {
      expect(avaliar(45, { [campo]: null }).estado).toBe("desconhecido");
    }
    for (const taxaConsumoPctPorHora of [NaN, Infinity, "12", -1]) {
      expect(avaliar(45, { taxaConsumoPctPorHora }).estado).toBe("desconhecido");
    }
    for (const amostras of [null, {}]) {
      expect(avaliar(45, { amostras })).toMatchObject({ estado: "desconhecido", motivos: ["amostras deve ser um array"] });
    }
    expect(avaliarAgente(leitura, { agora, idadeMaximaLeituraMin: null }).estado).toBe("desconhecido");
  });

  it("não atribui leitura velha a limite inválido e rejeita a opção na CLI", () => {
    const dados = { ...leitura, lidoEm: "2026-12-13T11:59:00Z" };
    for (const idadeMaximaLeituraMin of [-1, null, "0"]) {
      const opcoes = { agora, idadeMaximaLeituraMin };
      expect(avaliarAgente(dados, opcoes)).toMatchObject({
        estado: "desconhecido", motivos: ["idadeMaximaLeituraMin inválida"],
      });
      expect(executarCli(["avaliar"], JSON.stringify({ leitura, ...opcoes })).codigo).toBe(1);
    }
  });

  it("trata agora inválido conforme a interface", () => {
    const opcoes = { agora: "inválido" };
    expect(avaliarAgente(leitura, opcoes)).toMatchObject({ estado: "desconhecido", motivos: ["agora inválido"] });
    expect(executarCli(["avaliar"], JSON.stringify({ leitura, ...opcoes })).codigo).toBe(1);
    const atual = avaliar(45);
    expect(transicionar({ estado: "lixo" }, atual, opcoes).eventos[0]).toMatchObject({ de: null, em: atual.avaliadoEm });
  });

  it("degrada frentes ativas em estado desconhecido e preserva os cortes anteriores", () => {
    const tarefas = [comum, { ...rodando, id: "a", tipo: "volume" }, { ...rodando, id: "b", tipo: "preparo" },
      { ...rodando, id: "c" }, { ...comum, estado: "rodando" }];
    const plano = planejarDegradacao(tarefas, avaliar(-1));
    expect(plano.map(t => t.ordem)).toEqual([1, 2, 3, 5, 5]);
    expect(plano.slice(3).map(t => t.acao)).toEqual(["degradar-effort", "degradar-effort"]);
  });

  it("cancela custo inválido e nega retomada comum no bloqueio", () => {
    expect(podeDespachar({ ...comum, tipo: "retomada" }, avaliar(42)).permitido).toBe(false);
    for (const custoEstimadoPct of [null, -1, 101, "0", NaN, Infinity]) {
      const tarefa = { ...urgente, custoEstimadoPct };
      expect(podeDespachar(tarefa, avaliar(90)).permitido).toBe(false);
      expect(planejarDegradacao([tarefa], avaliar(90))[0]).toMatchObject({ ordem: 0, acao: "cancelar-despacho" });
    }
  });
});

describe("CLI real", () => {
  const script = fileURLToPath(new URL("./travessao.mjs", import.meta.url));
  const executar = (args, input = "") => spawnSync(process.execPath, [script, "avaliar", ...args],
    { input, encoding: "utf8", timeout: 5000 });

  it("indica uso antes de ler a entrada", () => {
    for (const args of [["--help"], ["--file"]]) {
      const resultado = executar(args);
      expect(resultado.status).toBe(1);
      expect(JSON.parse(resultado.stdout)).toEqual({ ok: false, erro: "uso: avaliar [--file caminho]" });
    }
  });

  it("retoma via stdin com código zero, log e despacho negado por projeção distante", () => {
    const resultado = executar([], JSON.stringify({ agora, leitura: comSaldo(48), anterior: { estado: "alerta" }, tarefas: [comum] }));
    expect(resultado.status).toBe(0);
    const saida = JSON.parse(resultado.stdout);
    expect(saida.avaliacao.estado).toBe("livre");
    expect(saida.despachos[0].permitido).toBe(false);
    expect(resultado.stderr.trim()).toBe(saida.transicao.log[0]);
    expect(resultado.stderr).toContain("retomada-automatica");
  });
});
