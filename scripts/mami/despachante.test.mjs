import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  executarCicloPersistido, lerEstado, parseAgyUsage, parseClaudeUsage, parseCodexRateLimits,
  planejarReconsultas, recalibrarConversao, regularCiclo, salvarEstado,
} from "./despachante.mjs";

const padraoTexto = JSON.stringify({
  versao: 1, cadenciaReconciliacaoHoras: 6, dataReavaliacao: "2099-12-31",
  passos: [{ id: "revisar", titulo: "Revisar", dono: "Ana", prazo: "2099-12-31" }],
});
const agora = "2026-12-13T12:00:00.000Z";
const reset = "2026-12-13T13:00:00.000Z";
const opcoes = { lidoEm: agora };
const agy = [
  "Gemini Models\tWeekly Limit Remaining\t63%\t2026-12-15T19:49:27Z",
  "Gemini Models\tFive Hour Limit Remaining\t80%\t2026-12-14T04:35:29Z",
  "Claude and GPT models\tWeekly Limit Remaining\t40%\t2026-12-19T02:01:47Z",
  "Claude and GPT models\tFive Hour Limit Remaining\t100%\t",
].join("\n");
const claude = `Uso
Current session: 1% used · 10m of 5h · resets Dec 13, 4:10pm (UTC)
Current week (all models): 11% used · day 2 of 7 · resets Dec 20, 2am (UTC)
Estatísticas`;
const codex = {
  limit_id: "codex",
  primary: { used_percent: 0, window_minutes: 300, resets_at: 1797235935 },
  secondary: { used_percent: 24, window_minutes: 10080, resets_at: 1797654429 },
};

describe("leituras das rotas", () => {
  it("preserva o TAB final e estima o reset apenas com 100%", () => {
    const leituras = parseAgyUsage(agy, opcoes);
    expect(leituras).toMatchObject([
      { agente: "agy-gemini", lidoEm: agora, semanal: { restantePct: 63 }, janela5h: { restantePct: 80 } },
      { agente: "agy-claude-gpt", semanal: { restantePct: 40 }, janela5h: { restantePct: 100, resetEm: "2026-12-13T17:00:00.000Z", resetEstimado: true } },
    ]);
    const agente = leituras[1].agente;
    expect(regularCiclo({ padraoTexto, agora, leituras, conversoes: { [agente]: 10 },
      tarefas: [{ agente, id: "x", prioridade: "P1" }] }).despachos[0].permitido).toBe(true);
    const parcial = parseAgyUsage(agy.replace("100%", "99%"), opcoes);
    expect(parcial[1].janela5h.resetEm).toBeNull();
    expect(regularCiclo({ agora, leituras: parcial, conversoes: { [agente]: 10 } })
      .agentes[agente].estadoEfetivo).toBe("desconhecido");
    for (const ruim of [agy.trim(), agy.replace("Gemini Models", "Outro"), agy.replace("63%", "101%"), agy.split("\n")[0]]) {
      expect(() => parseAgyUsage(ruim, opcoes)).toThrow();
    }
  });

  it("infere o ano em UTC e rejeita fusos ambíguos", () => {
    expect(parseClaudeUsage(claude, { lidoEm: new Date(agora) })).toEqual({
      agente: "claude-code", lidoEm: agora,
      janela5h: { restantePct: 99, resetEm: "2026-12-13T16:10:00.000Z" },
      semanal: { restantePct: 89, resetEm: "2026-12-20T02:00:00.000Z" },
    });
    expect(parseClaudeUsage(claude.replace("Dec 13", "Dec 31").replace("Dec 20, 2am (UTC)", "Jan 1, 12pm (GMT)"),
      { lidoEm: "2026-12-31T12:00Z" })
      .semanal.resetEm).toBe("2027-01-01T12:00:00.000Z");
    expect(parseClaudeUsage(claude.replace("4:10pm", "12pm"), { lidoEm: "2026-12-13T12:00:45Z" })
      .janela5h.resetEm).toBe(agora);
    for (const ruim of [claude.replace("Dec 13", "Mar 13"), claude.replace("Dec 20", "Mar 20"),
      claude.replace("4:10pm", "6pm"), claude.replace("Dec 20", "Dec 21"), claude.replace("UTC", "PST"), claude.replace("1%", "102%"), claude.replace("Dec 13", "Feb 31")]) {
      expect(() => parseClaudeUsage(ruim, opcoes)).toThrow();
    }
  });

  it("aceita evento, envelope e limites Codex, inclusive em JSON", () => {
    for (const objeto of [codex, { rate_limits: codex }, { payload: { rate_limits: codex } }]) {
      for (const valor of [objeto, JSON.stringify(objeto)]) {
        expect(parseCodexRateLimits(valor, opcoes)).toMatchObject({
          agente: "codex", lidoEm: agora, janela5h: { restantePct: 100, resetEm: new Date(1797235935000).toISOString() },
          semanal: { restantePct: 76 },
        });
      }
    }
    for (const troca of [{ window_minutes: 30 }, { used_percent: -1 }, { resets_at: 0 }, { resets_at: 1797235935000 }]) {
      expect(() => parseCodexRateLimits({ ...codex, primary: { ...codex.primary, ...troca } }, opcoes)).toThrow();
    }
  });

  it("exige carimbo com fuso nas três rotas", () => {
    for (const [parser, valor] of [[parseAgyUsage, agy], [parseClaudeUsage, claude], [parseCodexRateLimits, codex]]) {
      expect(() => parser(valor)).toThrow(/lidoEm/);
      expect(() => parser(valor, { lidoEm: "2026-12-13T12:00" })).toThrow(/lidoEm/);
    }
  });
});

const agente = "codex";
const comum = { agente, id: "fila", prioridade: "P2" };
const essencial = { ...comum, id: "urgente", prioridade: "P0" };
const saldo = (pct, lidoEm = agora, resetEm = reset) => ({
  agente, lidoEm, janela5h: { restantePct: pct, resetEm },
  semanal: { restantePct: 58 - (100 - pct) / 10, resetEm: "2026-12-20T12:00:00Z" },
  janelasAteResetSemanal: 10,
});
const base = { padraoTexto, agora, leituras: [saldo(90)], conversoes: { codex: 10 }, tarefas: [comum, essencial] };
const pastas = [];
async function arquivo() {
  const dir = await mkdtemp(join(tmpdir(), "despachante-"));
  pastas.push(dir);
  return join(dir, "estado.json");
}
afterEach(async () => {
  for (const dir of pastas.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("regulação", () => {
  it.each([comum, essencial])("reserva a margem em ordem para $prioridade", (t) => {
    const lote = (custos, taxa = 0) => regularCiclo({ ...base,
      leituras: [{ ...saldo(50), taxaConsumoPctPorHora: taxa }],
      tarefas: custos.map((custoEstimadoPct, i) => ({ ...t, id: String(i), custoEstimadoPct })),
    }).despachos.map((d) => d.permitido);
    expect(lote([4, 4, 4, 4])).toEqual([true, true, false, false]);
    expect(lote([4, 5, 4])).toEqual([true, false, true]);
    if (t === comum) expect(lote([4, 4], 2)).toEqual([true, false]);
  });

  it("reserva o custo da tarefa rodando antes de autorizar a próxima", () => {
    const r = regularCiclo({ ...base, leituras: [saldo(50)], tarefas: [
      { ...comum, estado: "rodando", custoEstimadoPct: 5 }, { ...comum, id: "nova", custoEstimadoPct: 4 },
    ] });
    expect(r.despachos.map((d) => d.permitido)).toEqual([true, false]);
  });

  it("rejeita queda semanal de zero ou um e acumula desde a base", () => {
    const inicial = regularCiclo(base).estado;
    inicial.agentes.codex.conversaoRecalibrada = 0;
    const passo = (estadoAnterior, leitura) => regularCiclo({ agora: leitura.lidoEm,
      estadoAnterior, leituras: [leitura] });
    const a = passo(inicial, { ...saldo(85, "2026-12-13T12:05Z"), semanal: saldo(90).semanal });
    expect(a.agentes.codex.conversao).toMatchObject({ usada: null, recalibrada: { ok: false } });
    expect(a.estado.agentes.codex.conversaoRecalibrada).toBeNull();
    const b = passo(a.estado, saldo(80, "2026-12-13T12:10Z"));
    expect(b.estado.agentes.codex.conversaoRecalibrada).toBeNull();
    const c = passo(b.estado, saldo(70, "2026-12-13T12:15Z"));
    expect(c.estado.agentes.codex.conversaoRecalibrada).toBe(10);
    expect(c.estado.agentes.codex.baseRecalibracao.lidoEm).toBe(agora);
    const d = passo(c.estado, saldo(100, reset, "2026-12-13T18:00Z"));
    expect(d.estado.agentes.codex.baseRecalibracao.lidoEm).toBe(reset);
  });

  it.each([[2, 4], [30, 15]])("limita a variação a partir de %i", (valor, esperado) => {
    const estadoAnterior = regularCiclo(base).estado;
    delete estadoAnterior.agentes.codex.referenciaRecalibracao; // Estado legado.
    estadoAnterior.agentes.codex.conversaoRecalibrada = valor;
    const leitura = saldo(70, "2026-12-13T12:15Z");
    const r = regularCiclo({ estadoAnterior, agora: leitura.lidoEm, leituras: [leitura] });
    expect(r.agentes.codex.conversao.usada).toBe(esperado);
    expect(r.estado.agentes.codex.conversaoRecalibrada).toBe(esperado);
    expect(r.estado.agentes.codex.referenciaRecalibracao).toBe(valor);
  });

  it.each([["12:05", "livre"], ["12:20", "desconhecido"]])("ignora atraso às %s sem falsa retomada", (hora, esperado) => {
    const estadoAnterior = regularCiclo(base).estado;
    const em = "2026-12-13T" + hora + "Z";
    const r = regularCiclo({ ...base, agora: em, estadoAnterior, leituras: [saldo(1, "2026-12-13T11:59Z")] });
    expect(r.agentes.codex.estadoEfetivo).toBe(esperado);
    expect(r.estado).toEqual(estadoAnterior);
    expect(r.eventos).toEqual([]);
    expect(r.log).toEqual([]);
    expect(regularCiclo({ ...base, agora: em, estadoAnterior: r.estado, leituras: [saldo(90, em)] }).eventos).toEqual([]);
  });

  it("eleva recuperação para alerta às 12:12 diante de leitura de 11:50", () => {
    const leitura = { ...saldo(45, agora, "2026-12-13T12:20Z"), taxaConsumoPctPorHora: 12 };
    const estadoAnterior = regularCiclo({ ...base, leituras: [leitura] }).estado;
    const atraso = { ...base, estadoAnterior, agora: "2026-12-13T12:12Z", leituras: [saldo(90, "2026-12-13T11:50Z")] };
    const r = regularCiclo(atraso);
    expect(r.agentes.codex.estadoEfetivo).toBe("alerta");
    expect(r.estado.agentes.codex.estado).toBe("alerta");
    expect(r.eventos).toMatchObject([{ de: "recuperacao", para: "alerta" }]);
    expect(r.log).toHaveLength(1);
    expect(r.despachos[0].permitido).toBe(false);
  });

  it("persiste e registra aperto ao reavaliar a última leitura", () => {
    const estadoAnterior = regularCiclo(base).estado;
    const r = regularCiclo({ ...base, estadoAnterior, conversoes: { codex: 100 },
      leituras: [saldo(1, "2026-12-13T11:50Z")] });
    expect(r.estado.agentes.codex.estado).toBe("bloqueado");
    expect(r.eventos).toMatchObject([{ de: "livre", para: "bloqueado" }]);
    expect(r.log).toHaveLength(1);
  });

  it.each(["recuperacao", "desconhecido"])("atraso nunca relaxa %s com reavaliação livre", (estado) => {
    const estadoAnterior = regularCiclo(base).estado;
    estadoAnterior.agentes.codex.estado = estado;
    const r = regularCiclo({ ...base, estadoAnterior, leituras: [saldo(1, "2026-12-13T11:50Z")] });
    expect(r.agentes.codex.estadoEfetivo).toBe(estado);
    expect(r.despachos[0].permitido).toBe(false);
    expect(r).toMatchObject({ eventos: [], log: [], estado: estadoAnterior });
  });

  it.each([[1, 2, 93], [undefined, 20, 97.5]])("refina a semente %s e aplica ao piso", (semente, usada, pisoPct) => {
    const leitura = saldo(80, "2026-12-13T12:10Z");
    const primeira = saldo(90);
    primeira.semanal.restantePct = 3;
    leitura.semanal.restantePct = 1;
    const r = regularCiclo({ agora: leitura.lidoEm, leituras: [leitura],
      estadoAnterior: regularCiclo({ ...base, leituras: [primeira], conversoes: { codex: semente } }).estado,
      conversoes: { codex: semente } });
    expect(r.agentes.codex.conversao).toMatchObject({ usada, origem: "recalibracao" });
    expect(r.agentes.codex.avaliacao.pisoPct).toBe(pisoPct);
  });

  it("nega P2 às 12:14 também quando chega uma leitura anterior à das 12:00", () => {
    const leitura = { ...saldo(62, agora, "2026-12-13T12:19Z"), taxaConsumoPctPorHora: 60 };
    const estadoAnterior = regularCiclo({ ...base, leituras: [leitura] }).estado;
    const ciclo = (leituras) => regularCiclo({ ...base, agora: "2026-12-13T12:14Z", estadoAnterior,
      leituras, tarefas: [{ ...comum, custoEstimadoPct: 4 }] });
    for (const r of [ciclo([leitura]), ciclo([saldo(90, "2026-12-13T11:50Z")])]) {
      expect(r.agentes.codex.avaliacao).toMatchObject({ restante5hPct: 48, pisoPct: 42 });
      expect(r.despachos[0].permitido).toBe(false);
    }
    expect(ciclo([]).despachos[0].permitido).toBe(false);
  });

  it("mantém o bloqueio ao reenviar a leitura recalibrada e ao repetir o saldo", () => {
    const primeira = saldo(90);
    primeira.semanal.restantePct = 34;
    const leitura = { ...saldo(70, "2026-12-13T12:10Z"), taxaConsumoPctPorHora: 0 };
    leitura.semanal.restantePct = 30;
    const ciclo = (estadoAnterior, em) => regularCiclo({ ...base, estadoAnterior, agora: em,
      leituras: [{ ...leitura, lidoEm: em }] });
    const inicial = ciclo(regularCiclo({ ...base, leituras: [primeira] }).estado, leitura.lidoEm);
    expect(inicial.agentes.codex.conversao).toMatchObject({ usada: 20, origem: "recalibracao" });
    expect(inicial.agentes.codex.estadoEfetivo).toBe("bloqueado");
    const replay = ciclo(inicial.estado, leitura.lidoEm);
    expect(replay.agentes.codex.conversao.origem).toBe("persistida");
    for (const r of [replay, ciclo(replay.estado, "2026-12-13T12:11Z")]) {
      expect(r.agentes.codex.conversao.usada).toBe(20);
      expect(r.agentes.codex.estadoEfetivo).toBe("bloqueado");
      expect(r.eventos).toEqual([]);
    }
  });

  it("ancora o limite na base mesmo com coleta nova e outra queda", () => {
    const ciclo = (estadoAnterior, leitura, semanal) => {
      leitura.semanal.restantePct = semanal;
      return regularCiclo({ ...base, estadoAnterior, agora: leitura.lidoEm, conversoes: { codex: 20 },
        leituras: [{ ...leitura, taxaConsumoPctPorHora: 0 }] });
    };
    const a = ciclo(undefined, saldo(100), 26);
    const b = ciclo(a.estado, saldo(60, "2026-12-13T12:05Z"), 24);
    const c = ciclo(b.estado, saldo(60, "2026-12-13T12:06Z"), 24);
    const d = ciclo(c.estado, saldo(59, "2026-12-13T12:07Z"), 24);
    for (const r of [b, c, d]) {
      expect(r.estado.agentes.codex.referenciaRecalibracao).toBe(20);
      expect(r.agentes.codex).toMatchObject({ conversao: { usada: 10 }, estadoEfetivo: "bloqueado" });
      expect(r.despachos[0].permitido).toBe(false);
    }
    expect(b.agentes.codex.avaliacao.pisoPct).toBe(72);
    expect(c.agentes.codex.conversao.origem).toBe("persistida");
    expect(d.agentes.codex.conversao.origem).toBe("recalibracao");
    for (const r of [c, d]) expect(r).toMatchObject({ eventos: [], log: [] });
    const e = ciclo(d.estado, saldo(100, reset, "2026-12-13T18:00Z"), 24);
    expect(e.estado.agentes.codex.referenciaRecalibracao).toBe(10);
    const f = ciclo(e.estado, saldo(60, "2026-12-13T13:05Z", "2026-12-13T18:00Z"), 22);
    expect(f.agentes.codex.conversao.usada).toBe(5);
  });

  it("ignora a declaração de ociosidade quando há tarefa rodando", () => {
    const em = "2026-12-13T10:00Z";
    const leitura = { ...saldo(60, em), taxaConsumoPctPorHora: 12, semAtividadeDesde: em };
    const r = regularCiclo({ ...base, leituras: [leitura], tarefas: [{ ...comum, estado: "rodando" }] });
    expect(r.agentes.codex.frescor).toMatchObject({ ok: false, idadeMin: 120, estendidoPorDeclaracao: false });
  });

  it.each([1, 60, 61])("aplica tolerância ao reset semanal com diferença de %i s", (segundos) => {
    const leitura = saldo(70, "2026-12-13T12:10Z");
    leitura.semanal.resetEm = new Date(Date.parse(leitura.semanal.resetEm) + segundos * 1000).toISOString();
    const r = regularCiclo({ ...base, agora: leitura.lidoEm, estadoAnterior: regularCiclo(base).estado, leituras: [leitura] });
    expect(r.estado.agentes.codex.baseRecalibracao.lidoEm).toBe(segundos <= 60 ? agora : new Date(leitura.lidoEm).toISOString());
    expect(r.agentes.codex.conversao.recalibrada.ok).toBe(segundos <= 60);
  });

  it("desconta 14 min das duas cotas sem alterar a medição", () => {
    const leitura = { ...saldo(54, agora, "2026-12-13T12:24Z"), taxaConsumoPctPorHora: 60 };
    const r = regularCiclo({ ...base, agora: "2026-12-13T12:14Z", leituras: [leitura] });
    expect(r.agentes.codex.avaliacao).toMatchObject({ restante5hPct: 40, pisoPct: 42, estado: "bloqueado" });
    expect(r.despachos[0].permitido).toBe(false);
    const original = { janela5h: { restantePct: 54 }, semanal: { restantePct: 53.4 } };
    expect(r.estado.agentes.codex).toMatchObject({ ultimaLeitura: original, baseRecalibracao: original,
      amostras: [{ restante5hPct: 54 }] });
  });

  it.each([1, 60, 61])("trata variação de %i s no resets_at e desconta a taxa inferida", (segundos) => {
    const leitura = saldo(70, "2026-12-13T12:10Z", new Date(Date.parse(reset) + segundos * 1000).toISOString());
    const r = regularCiclo({ ...base, agora: "2026-12-13T12:15Z", estadoAnterior: regularCiclo(base).estado, leituras: [leitura] });
    const mesma = segundos <= 60;
    expect(r.estado.agentes.codex.amostras).toHaveLength(mesma ? 2 : 1);
    expect(r.estado.agentes.codex.baseRecalibracao.lidoEm).toBe(mesma ? agora : new Date(leitura.lidoEm).toISOString());
    expect(r.agentes.codex.conversao.recalibrada.ok).toBe(mesma);
    expect(r.agentes.codex.avaliacao).toMatchObject({ taxaConsumoPctPorHora: mesma ? 120 : null, restante5hPct: mesma ? 60 : 70 });
  });

  it("reinicia série e base quando o saldo sobe", () => {
    const leitura = saldo(95, "2026-12-13T12:10Z");
    const r = regularCiclo({ ...base, agora: leitura.lidoEm, estadoAnterior: regularCiclo(base).estado, leituras: [leitura] });
    expect(r.estado.agentes.codex.amostras).toHaveLength(1);
    expect(r.estado.agentes.codex.baseRecalibracao.lidoEm).toBe(new Date(leitura.lidoEm).toISOString());
  });

  it.each([undefined, "inválido", "2026-12-13T11:40", "2026-12-13T11:41Z", "2026-12-13T11:40:00.000Z"])(
    "exige declaração válida para 20 min ocioso (%s)", (semAtividadeDesde) => {
      const leitura = { ...saldo(90, "2026-12-13T11:40Z"), taxaConsumoPctPorHora: 12, semAtividadeDesde };
      const r = regularCiclo({ ...base, leituras: [leitura] });
      const valida = semAtividadeDesde === "2026-12-13T11:40:00.000Z";
      expect(r.agentes.codex.frescor.estendidoPorDeclaracao).toBe(valida);
      expect(r.despachos[0].permitido).toBe(valida);
      expect(r.agentes.codex.avaliacao.restante5hPct).toBe(90);
    });

  it("retoma P2 após reset ocioso sem projetar a taxa da janela vencida", () => {
    const ciclo = (estadoAnterior, leitura, em = leitura.lidoEm) => regularCiclo({
      ...base, estadoAnterior, agora: em, leituras: [leitura], tarefas: [comum],
    });
    const a = ciclo(undefined, saldo(80, "2026-12-13T10:00Z"));
    const leitura = saldo(40, "2026-12-13T11:00Z");
    const b = ciclo(a.estado, leitura);
    expect(b.agentes.codex).toMatchObject({ estadoEfetivo: "bloqueado", avaliacao: { taxaConsumoPctPorHora: 40 } });
    const c = ciclo(b.estado, { ...leitura, semAtividadeDesde: leitura.lidoEm }, "2026-12-13T13:10Z");
    expect(c.log[0]).toContain("retomada-automatica");
    expect(c.despachos[0].permitido).toBe(true);
    expect(c.estado.agentes.codex.amostras).toHaveLength(2);
    expect(c.estado.agentes.codex.amostras).toEqual(b.estado.agentes.codex.amostras);
  });

  it("estima os dois resets vencidos durante ociosidade declarada", () => {
    const leitura = { ...saldo(5, "2026-12-13T11:40Z", agora), semAtividadeDesde: "2026-12-13T11:00Z",
      semanal: { restantePct: 1, resetEm: agora } };
    const r = regularCiclo({ ...base, leituras: [leitura] });
    expect(r.agentes.codex.avaliacao).toMatchObject({ restante5hPct: 100, semanalEfetivoPct: 100,
      reset5hEstimado: true, resetSemanalEstimado: true, reset5hEm: "2026-12-13T17:00:00.000Z",
      resetSemanalEm: "2026-12-20T12:00:00.000Z" });
    expect(r.estado.agentes.codex.ultimaLeitura.janela5h.restantePct).toBe(5);
  });

  it("omite marcos imediatos ou já atingidos", () => {
    const marcos = (estado, cruzaPisoEm) => planejarReconsultas({ agente, estado, projecao: { cruzaPisoEm } }, agora)
      .map((m) => m.motivo);
    expect(marcos("livre", "2026-12-13T12:15Z")).toEqual(["alerta-5min", "cruzamento"]);
    expect(marcos("recuperacao", "2026-12-13T12:25Z")).toEqual(["alerta-5min", "cruzamento"]);
    for (const estado of ["alerta", "bloqueado"]) {
      expect(marcos(estado, "2026-12-13T12:25Z")).toEqual(["cruzamento"]);
      expect(marcos(estado, agora)).toEqual([]);
    }
  });

  it("identifica o agente e o campo corrompido", () => {
    for (const [campo, valor] of [["ultimaLeitura", {}], ["ultimaLeitura", "x"], ["baseRecalibracao", {}],
      ["referenciaRecalibracao", 0], ["referenciaRecalibracao", "20"],
      ["amostras", [{ em: agora, restante5hPct: -1 }]], ["eventos", [null]], ["reset5hEm", "x"], ["atualizadoEm", null]]) {
      const estadoAnterior = regularCiclo(base).estado;
      estadoAnterior.agentes.codex[campo] = valor;
      expect(() => regularCiclo({ ...base, estadoAnterior })).toThrow("codex." + campo);
    }
  });

  it("recupera lock órfão e respeita PID vivo só até o teto de 10 minutos", async () => {
    const caminho = await arquivo();
    const lock = caminho + ".lock";
    const criar = async (pid) => {
      await writeFile(lock, JSON.stringify({ pid, em: new Date(0).toISOString() }));

    };
    await criar(2147483647);
    await executarCicloPersistido(caminho, base);
    await criar(process.pid);
    const antigo = new Date(Date.now() - 601000);
    await utimes(lock, antigo, antigo);
    await executarCicloPersistido(caminho, base);
    await criar(process.pid);
    await expect(executarCicloPersistido(caminho, base)).rejects.toThrow(/ocupado/);
    expect(JSON.parse(await readFile(lock, "utf8")).pid).toBe(process.pid);
  });

  it("nega por frescor e mantém continuidade essencial com aviso", () => {
    for (const lidoEm of [undefined, "inválido", "2026-12-13T11:44Z", "2026-12-13T12:01Z"]) {
      const r = regularCiclo({ ...base, leituras: [{ ...saldo(90), lidoEm }] });
      expect(r.agentes.codex).toMatchObject({ frescor: { ok: false }, estadoEfetivo: "desconhecido" });
      expect(r.despachos).toMatchObject([
        { permitido: false, motivo: expect.stringContaining("frescor") },
        { permitido: true, motivo: expect.stringContaining("alerta") },
      ]);
      expect(r.estado.agentes.codex.ultimaLeitura).toBeNull();
    }
    expect(regularCiclo({ ...base, leituras: [saldo(90, "2026-12-13T11:45Z")] }).despachos[0].permitido).toBe(true);
  });

  it("preserva ordem intercalada e nega sem leitura", () => {
    const r = regularCiclo({ ...base, tarefas: [comum, { ...comum, agente: "outro" }, essencial] });
    expect(r.despachos).toMatchObject([{ permitido: true }, { agente: "outro", permitido: false,
      motivo: expect.stringContaining("sem leitura") }, { id: "urgente", permitido: true }]);
    expect(r.agentes.outro.degradacao[0].ordem).toBe(3);
    expect(r.agentes.codex.reconsultas).toEqual([]);
  });

  it("respeita a histerese em todas as decisões", () => {
    const r = regularCiclo({ ...base, leituras: [{ ...saldo(43), taxaConsumoPctPorHora: 0 }],
      estadoAnterior: { version: 1, agentes: { codex: { ...regularCiclo(base).estado.agentes.codex, estado: "alerta" } } } });
    expect(r.agentes.codex).toMatchObject({ avaliacao: { estado: "livre" }, estadoEfetivo: "recuperacao" });
    expect(r.despachos[0].permitido).toBe(false);
    expect(r.degradacao[0].ordem).toBe(3);
    expect(r.reconsultas[0].em).toBe(reset);
  });

  it("corta na ordem, bloqueia e retoma após o reset no mesmo arquivo", async () => {
    const caminho = await arquivo();
    const rodando = { ...comum, estado: "rodando" };
    const tarefas = [
      { ...rodando, prioridade: "P1", id: "p1" }, { ...rodando, id: "p2" },
      { ...rodando, prioridade: "P3", id: "p3" }, comum,
      { ...comum, id: "doc", tipo: "documentacao" }, { ...comum, id: "extra", tipo: "revisao-extra" },
    ];
    const ciclo = (leitura) => executarCicloPersistido(caminho, { ...base, agora: leitura.lidoEm, tarefas, leituras: [leitura] });
    const a = await ciclo({ ...saldo(45), taxaConsumoPctPorHora: 12 });
    expect(a.agentes.codex).toMatchObject({ estadoEfetivo: "recuperacao", avaliacao: { pisoPct: 42 } });
    expect(a.despachos.every((d) => !d.permitido)).toBe(true);
    expect(a.degradacao.map(({ id, ordem }) => [id, ordem])).toEqual([
      ["extra", 1], ["doc", 2], ["fila", 3], ["p3", 4], ["p2", 4], ["p1", 5],
    ]);
    expect(a.reconsultas.map(({ motivo, em }) => [motivo, em])).toEqual([
      ["alerta-5min", "2026-12-13T12:10:00.000Z"],
      ["cruzamento", "2026-12-13T12:15:00.000Z"], ["reset-janela", reset],
    ]);
    expect(planejarReconsultas(a.agentes.codex.avaliacao, "2026-12-13T12:01Z")).toEqual(a.reconsultas);
    const b = await ciclo(saldo(42, "2026-12-13T12:15Z"));
    expect(b.agentes.codex.estadoEfetivo).toBe("bloqueado");
    expect(b.despachos[3].permitido).toBe(false);
    expect(b.reconsultas).toEqual([{ agente, motivo: "reset-janela", em: reset }]);
    const c = await ciclo(saldo(100, reset, "2026-12-13T18:00Z"));
    expect(c.eventos).toMatchObject([{ tipo: "retomada-automatica", de: "bloqueado", motivo: "reset-janela" }]);
    expect(c.log[0]).toContain("retomada-automatica");
    expect(c.despachos[3].permitido).toBe(true);
    expect(c.degradacao).toEqual([]);
    expect((await lerEstado(caminho)).agentes.codex.eventos).toHaveLength(3);
  });

  it("recalibra e calcula a taxa entre amostras, inclusive com configuração", () => {
    const primeira = saldo(90);
    const segunda = saldo(70, "2026-12-13T12:10Z");
    expect(recalibrarConversao(primeira, segunda)).toEqual({ ok: true, conversaoPpSemanalPorJanela: 10, motivo: null });
    for (const outra of [saldo(89, segunda.lidoEm), saldo(80, segunda.lidoEm, "2026-12-13T18:00Z"),
      { ...segunda, agente: "outro" }, { ...segunda, semanal: { ...segunda.semanal, restantePct: 99 } }]) {
      expect(recalibrarConversao(primeira, outra).ok).toBe(false);
    }
    const inicial = regularCiclo({ agora, leituras: [primeira] });
    expect(inicial.restrito).toBe(true);
    const entrada = { agora: segunda.lidoEm, leituras: [segunda], estadoAnterior: inicial.estado };
    const r = regularCiclo(entrada);
    expect(r.agentes.codex.conversao).toMatchObject({ origem: "recalibracao", usada: 10 });
    expect(r.agentes.codex.avaliacao.taxaConsumoPctPorHora).toBe(120);
    const configurado = regularCiclo({ ...entrada, conversoes: { codex: 12 } });
    expect(configurado.agentes.codex.conversao.usada).toBe(10);
    expect(configurado.estado.agentes.codex.conversaoRecalibrada).toBe(10);
    const replay = regularCiclo({ ...entrada, estadoAnterior: configurado.estado });
    expect(replay.agentes.codex.conversao.origem).toBe("persistida");
    expect(replay.estado.agentes.codex.amostras).toHaveLength(2);
  });

  it("preserva agentes entre gravações concorrentes e recusa corrupção", async () => {
    const caminho = await arquivo();
    const vazio = await lerEstado(caminho);
    expect(vazio).toEqual({ version: 1, agentes: {} });
    await salvarEstado(caminho, vazio);
    expect(await lerEstado(caminho)).toEqual(vazio);
    await Promise.all([executarCicloPersistido(caminho, base),
      executarCicloPersistido(caminho, { agora, leituras: [], tarefas: [{ ...comum, agente: "outro" }] })]);
    expect(Object.keys((await lerEstado(caminho)).agentes).sort()).toEqual(["codex", "outro"]);
    for (const ruim of ["{", '{"version":2,"agentes":{}}']) {
      await writeFile(caminho, ruim);
      await expect(executarCicloPersistido(caminho, base)).rejects.toThrow();
      await expect(lerEstado(caminho)).rejects.toThrow();
    }
  });
});

describe("contrato de despacho no ciclo (#704)", () => {
  const despacho = (extra = {}) => ({
    id: "fila", issue: 704, criterio: "ligar filas ao ciclo",
    aceite: [{ id: "A1", descricao: "simulação ponta a ponta" }],
    dono: "codex", arquivos: ["scripts/mami/filas.mjs"], porte: "media",
    despachadoEm: agora, tentativa: 1, ...extra,
  });
  const comContrato = (contrato = { despacho: despacho() }, extra = {}) => ({
    ...comum, custoEstimadoPct: 1, contrato, ...extra,
  });
  const ciclo = (tarefas, extra = {}) => regularCiclo({ ...base, tarefas, ...extra });

  it("libera só quando cota e contrato liberam juntos", () => {
    const [decisao] = ciclo([comContrato()]).despachos;
    expect(decisao.permitido).toBe(true);
    expect(decisao.motivo).toContain("contrato liberado (aguardando-confirmacao)");
    expect(decisao.contrato).toMatchObject({ liberado: true, estado: "aguardando-confirmacao" });
  });

  it("barra por DoR, dono exclusivo e TTL mesmo com cota livre", () => {
    const dor = ciclo([comContrato({ despacho: despacho({ aceite: [] }) })]).despachos[0];
    expect(dor).toMatchObject({ permitido: false, contrato: { liberado: false, estado: "barrado-dor" } });
    expect(dor.motivo).toContain("contrato:");
    const dono = ciclo([comContrato({
      despacho: despacho(),
      reservas: [{ id: "outra", dono: "agy-gemini", arquivos: ["scripts/mami"], ativa: true }],
    })]).despachos[0];
    expect(dono.permitido).toBe(false);
    expect(dono.motivo).toContain("conflito de dono exclusivo");
    const ttl = ciclo([comContrato({
      despacho: despacho({ porte: "pequena", despachadoEm: "2026-12-13T11:00:00.000Z" }),
      confirmacao: { id: "fila", dono: "codex", confirmadoEm: "2026-12-13T11:01:00.000Z" },
    })]).despachos[0];
    expect(ttl).toMatchObject({ permitido: false, contrato: { estado: "escalonado" } });
    expect(ttl.motivo).toContain("circuit-breaker");
  });

  it("barra dono ou id divergentes da tarefa e contrato já fechado", () => {
    for (const contrato of [
      { despacho: despacho({ dono: "outro" }) },
      { despacho: despacho({ id: "outra" }) },
    ]) {
      expect(ciclo([comContrato(contrato)]).despachos[0].permitido).toBe(false);
    }
    const fechado = ciclo([comContrato({
      despacho: despacho(),
      confirmacao: { id: "fila", dono: "codex", confirmadoEm: agora },
      retorno: {
        id: "fila", dono: "codex", retornadoEm: agora, resultado: "concluido",
        evidencias: [{ aceiteId: "A1", evidencia: "simulação verde" }],
      },
    })]).despachos[0];
    expect(fechado).toMatchObject({
      permitido: false, contrato: { estado: "fechado", podeFechar: true, liberado: false },
    });
    expect(fechado.motivo).toContain("já fechado");
  });

  it("exigirContrato barra sem contrato; sem exigir, consulta legada é só cota", () => {
    const exigido = ciclo([comum], { exigirContrato: true }).despachos[0];
    expect(exigido).toMatchObject({ permitido: false, contrato: { estado: "sem-contrato" } });
    const legado = ciclo([comum]).despachos[0];
    expect(legado).toMatchObject({ permitido: true, contrato: null });
    expect(() => ciclo([comum], { exigirContrato: "sim" })).toThrow(/exigirContrato/);
  });

  it("contrato barrado não consome a margem do lote", () => {
    const valida = (id) => comContrato(
      { despacho: despacho({ id }) }, { id, custoEstimadoPct: 4 });
    const barrada = comContrato(
      { despacho: despacho({ aceite: [] }) }, { custoEstimadoPct: 4 });
    const r = ciclo([barrada, valida("segunda"), valida("terceira")],
      { leituras: [saldo(50)] });
    expect(r.despachos.map((d) => d.permitido)).toEqual([false, true, true]);
  });

  it("cota barra por piso e por frescor mesmo com contrato liberado", () => {
    const piso = ciclo([comContrato()], { leituras: [saldo(40)] }).despachos[0];
    expect(piso.permitido).toBe(false);
    expect(piso.contrato.liberado).toBe(true);
    const velha = ciclo([comContrato()],
      { leituras: [saldo(90, "2026-12-13T11:44Z")] }).despachos[0];
    expect(velha.permitido).toBe(false);
    expect(velha.motivo).toContain("frescor");
  });
});

describe("padrão operacional", () => {
  it("revalida o texto exato a cada ciclo, inclusive com estado anterior", () => {
    const inicial = regularCiclo(base);
    const texto = padraoTexto + "\r\n";
    const r = regularCiclo({ ...base, estadoAnterior: inicial.estado, padraoTexto: texto });
    expect(r.padrao).toEqual({ ok: true, versao: 1, sha256: createHash("sha256").update(texto).digest("hex") });
    expect(r.padrao.sha256).not.toBe(inicial.padrao.sha256);
    expect(r.despachos.every(d => d.permitido)).toBe(true);
  });

  it.each([
    [undefined, "padrao-ausente"],
    ["{", "json-invalido"],
    [padraoTexto.replace("2099-12-31", "2026-12-12"), "data-vencida"],
    [padraoTexto.replace("Ana", "Ana e Bia"), "dono-multiplo"],
    [padraoTexto.replace('"dono":"Ana",', ""), "chave-faltante"],
    [padraoTexto.replace(',"prazo":"2099-12-31"', ""), "chave-faltante"],
  ])("bloqueia o lote inclusive P0 (caso %#)", (texto, codigo) => {
    const r = regularCiclo({ ...base, padraoTexto: texto });
    expect(r).toMatchObject({ restrito: true, padrao: { ok: false, erros: [{ codigo }] } });
    expect(r.despachos.map(d => d.permitido)).toEqual([false, false]);
    expect(r.agentes.codex.despachos[0].motivo).toContain(codigo);
  });

  it("vence à meia-noite de Boa Vista", () => {
    const ciclo = agora => regularCiclo({ agora, leituras: [], padraoTexto: padraoTexto.replaceAll("2099-12-31", "2026-12-13") });
    expect(ciclo("2026-12-14T03:59Z").padrao.ok).toBe(true);
    expect(ciclo("2026-12-14T04:00Z").padrao.erros.map(e => e.codigo)).toEqual(["data-vencida", "prazo-vencido"]);
  });
});

describe("CLI", () => {
  const script = fileURLToPath(new URL("./despachante.mjs", import.meta.url));
  const executar = (args, input) => spawnSync(process.execPath, [script, ...args], { input, encoding: "utf8", timeout: 5000 });
  it.each([
    [undefined, "padrao-ausente"],
    ["{", "json-invalido"],
  ])("CLI retorna 2 para %s (%s)", (texto, codigo) => {
    const r = executar(["ciclo"], JSON.stringify({ ...base, padraoTexto: texto }));
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout).padrao.erros).toMatchObject([{ codigo }]);
  });

  it("processa parse, ciclo e erros", async () => {
    const p = executar(["parse", "--fonte", "agy", "--lido-em", agora], agy);
    expect(p.status).toBe(0);
    expect(JSON.parse(p.stdout)).toEqual(parseAgyUsage(agy, opcoes));
    const caminho = await arquivo();
    const args = ["ciclo", "--estado", caminho];
    expect(executar(args, JSON.stringify({ ...base, leituras: [] })).status).toBe(2);
    await writeFile(caminho + ".entrada", JSON.stringify({ ...base, estadoAnterior: { version: 9 } }));
    const r = executar([...args, "--file", caminho + ".entrada"], "");
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("retomada-automatica");
    expect(executar(["ciclo"], "{").status).toBe(1);
  });

  it("encerra uso inválido mesmo com stdin aberto", async () => {
    for (const args of [["ciclo", "--file"], ["parse", "--fonte", "agy", "--lido-em", "ontem"], ["parse", "--fonte", "x"]]) {
      const filho = spawn(process.execPath, [script, ...args], { timeout: 2000 });
      let stdout = "";
      filho.stdout.on("data", (parte) => { stdout += parte; });
      expect((await once(filho, "close"))[0]).toBe(1);
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, erro: expect.any(String) });
    }
  });
});


it("documenta a coleta UTC, as sementes e a integração com filas", async () => {
  const doc = (nome) => readFile(new URL("../../docs/mami/" + nome + ".md", import.meta.url), "utf8");
  const guia = await doc("despachante");
  expect(guia).toContain('TZ=UTC claude -p "/usage"');
  expect(guia).toContain("conversoes.json");
  expect(guia).toMatch(/ultimaLeitura.*baseRecalibracao/);
  expect(guia).toMatch(/rodando.*reserva margem/);
  expect(guia).toMatch(/filas\.mjs.*despachar.*concluir/);
  expect(await doc("travessao")).toContain("(despachante.md)");
});
