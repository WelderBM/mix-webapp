import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  executarCicloPersistido, lerEstado, parseAgyUsage, parseClaudeUsage, parseCodexRateLimits,
  planejarReconsultas, recalibrarConversao, regularCiclo, salvarEstado,
} from "./despachante.mjs";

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
Current session: 1% used · 10m of 5h · resets Dec 14, 8:10am (UTC)
Current week (all models): 11% used · day 2 of 7 · resets Dec 20, 2am (UTC)
Estatísticas`;
const codex = {
  limit_id: "codex",
  primary: { used_percent: 0, window_minutes: 300, resets_at: 1797235935 },
  secondary: { used_percent: 24, window_minutes: 10080, resets_at: 1797654429 },
};

describe("leituras das rotas", () => {
  it("preserva o TAB final e fecha o despacho sem reset", () => {
    const leituras = parseAgyUsage(agy, opcoes);
    expect(leituras).toMatchObject([
      { agente: "agy-gemini", lidoEm: agora, semanal: { restantePct: 63 }, janela5h: { restantePct: 80 } },
      { agente: "agy-claude-gpt", semanal: { restantePct: 40 }, janela5h: { restantePct: 100, resetEm: null } },
    ]);
    const agente = leituras[1].agente;
    expect(regularCiclo({ agora, leituras, conversoes: { [agente]: 10 },
      tarefas: [{ agente, id: "x", prioridade: "P1" }] }).despachos[0].permitido).toBe(false);
    for (const ruim of [agy.trim(), agy.replace("Gemini Models", "Outro"), agy.replace("63%", "101%"), agy.split("\n")[0]]) {
      expect(() => parseAgyUsage(ruim, opcoes)).toThrow();
    }
  });

  it("infere o ano em UTC e rejeita fusos ambíguos", () => {
    expect(parseClaudeUsage(claude, { lidoEm: new Date(agora) })).toEqual({
      agente: "claude-code", lidoEm: agora,
      janela5h: { restantePct: 99, resetEm: "2026-12-14T08:10:00.000Z" },
      semanal: { restantePct: 89, resetEm: "2026-12-20T02:00:00.000Z" },
    });
    expect(parseClaudeUsage(claude.replace("Dec 20, 2am (UTC)", "Jan 1, 12pm (GMT)"), opcoes)
      .semanal.resetEm).toBe("2027-01-01T12:00:00.000Z");
    for (const ruim of [claude.replace("UTC", "PST"), claude.replace("1%", "102%"), claude.replace("Dec 14", "Feb 31")]) {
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
const base = { agora, leituras: [saldo(90)], conversoes: { codex: 10 }, tarefas: [comum, essencial] };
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
      estadoAnterior: { version: 1, agentes: { codex: { estado: "alerta" } } } });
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
      ["recuperacao-15min", agora], ["alerta-5min", "2026-12-13T12:10:00.000Z"],
      ["cruzamento", "2026-12-13T12:15:00.000Z"], ["reset-janela", reset],
    ]);
    expect(planejarReconsultas(a.agentes.codex.avaliacao, "2026-12-13T12:01Z")).toEqual(a.reconsultas.slice(1));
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
    const segunda = saldo(80, "2026-12-13T12:10Z");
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
    expect(r.agentes.codex.avaliacao.taxaConsumoPctPorHora).toBe(60);
    const configurado = regularCiclo({ ...entrada, conversoes: { codex: 12 } });
    expect(configurado.agentes.codex.conversao.usada).toBe(12);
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

describe("CLI", () => {
  const script = fileURLToPath(new URL("./despachante.mjs", import.meta.url));
  const executar = (args, input) => spawnSync(process.execPath, [script, ...args], { input, encoding: "utf8", timeout: 5000 });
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
