import { readFileSync } from "node:fs";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  ALERTA_MIN, RECUPERACAO_MIN, avaliarAgente, planejarDegradacao, podeDespachar, transicionar,
} from "./travessao.mjs";

const objeto = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const texto = (v) => typeof v === "string" && v.trim().length > 0;
const percentual = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
const iso = (ms) => new Date(ms).toISOString();
const porData = (a, b) => Date.parse(a.em) - Date.parse(b.em);

function exigir(ok, mensagem) {
  if (!ok) throw new Error(mensagem);
}

function instante(v) {
  if (v instanceof Date) return v.getTime();
  if (!texto(v) || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(v)) return NaN;
  // Date.parse normaliza dias impossíveis, como 31 de fevereiro.
  const dia = v.slice(0, 10);
  const data = new Date(dia);
  if (!Number.isFinite(data.getTime()) || iso(data).slice(0, 10) !== dia) return NaN;
  return Date.parse(v);
}

function carimbo(v, campo = "lidoEm") {
  const ms = instante(v);
  exigir(Number.isFinite(ms), campo + " inválido ou sem fuso");
  return iso(ms);
}

function numeroPct(v) {
  exigir(/^\d+(?:\.\d+)?%$/.test(v), "percentual inválido");
  const pct = Number(v.slice(0, -1));
  exigir(percentual(pct), "percentual fora de 0..100");
  return pct;
}

export function parseAgyUsage(entrada, opcoes) {
  const lidoEm = carimbo(opcoes?.lidoEm);
  exigir(texto(entrada), "agy usage vazio");
  const grupos = new Map([["Gemini Models", "agy-gemini"], ["Claude and GPT models", "agy-claude-gpt"]]);
  const campos = new Map([["Weekly Limit Remaining", "semanal"], ["Five Hour Limit Remaining", "janela5h"]]);
  const leituras = new Map();
  // trim() apagaria o último TAB quando a janela ainda não começou.
  for (const linha of entrada.replace(/\r?\n$/, "").split(/\r?\n/)) {
    const partes = linha.split("\t");
    exigir(partes.length === 4, "linha TSV inválida em agy usage");
    const [grupo, limite, pct, reset] = partes;
    const agente = grupos.get(grupo);
    const campo = campos.get(limite);
    exigir(agente && campo, "grupo ou limite agy desconhecido");
    const leitura = leituras.get(agente) ?? { agente, lidoEm };
    exigir(!Object.hasOwn(leitura, campo), "limite agy duplicado");
    leitura[campo] = { restantePct: numeroPct(pct), resetEm: reset === "" ? null : carimbo(reset, "resetEm") };
    leituras.set(agente, leitura);
  }
  for (const l of leituras.values()) exigir(l.janela5h && l.semanal, "grupo agy incompleto");
  return [...leituras.values()];
}

function resetClaude(valor, lidoEm) {
  const partes = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{1,2})(?::([0-5]\d))?(am|pm) \((UTC|GMT)\)$/.exec(valor);
  exigir(partes, "reset Claude inválido, esperado UTC/GMT");
  const [, nome, dia, hora, minuto = "0", periodo] = partes;
  const mes = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").indexOf(nome);
  exigir(mes >= 0 && +hora >= 1 && +hora <= 12, "mês ou hora Claude inválido");
  const ano = new Date(lidoEm).getUTCFullYear();
  for (const y of [ano, ano + 1]) {
    const data = new Date(Date.UTC(y, mes, +dia, +hora % 12 + (periodo === "pm" ? 12 : 0), +minuto));
    if (data.getUTCMonth() === mes && data > new Date(lidoEm)) return iso(data);
  }
  throw new Error("data de reset Claude inválida");
}

export function parseClaudeUsage(entrada, opcoes) {
  const lidoEm = carimbo(opcoes?.lidoEm);
  exigir(texto(entrada), "usage Claude vazio");
  const linhas = entrada.split(/\r?\n/).map((linha) => linha.trim());
  function janela(rotulo, duracao) {
    const candidatas = linhas.filter((linha) => linha.startsWith(rotulo));
    exigir(candidatas.length === 1, rotulo + " ausente ou duplicado");
    const partes = /^ (\S+) used · (.+) · resets (.+)$/.exec(candidatas[0].slice(rotulo.length));
    exigir(partes && partes[2].endsWith(duracao), "formato inválido em " + rotulo);
    return { restantePct: 100 - numeroPct(partes[1]), resetEm: resetClaude(partes[3], lidoEm) };
  }
  return {
    agente: "claude-code", lidoEm,
    janela5h: janela("Current session:", " of 5h"),
    semanal: janela("Current week (all models):", " of 7"),
  };
}

export function parseCodexRateLimits(entrada, opcoes) {
  const lidoEm = carimbo(opcoes?.lidoEm);
  const evento = typeof entrada === "string" ? JSON.parse(entrada) : entrada;
  exigir(objeto(evento), "evento Codex inválido");
  const fonte = Object.hasOwn(evento, "payload") ? evento.payload : evento;
  const limites = objeto(fonte) && Object.hasOwn(fonte, "rate_limits") ? fonte.rate_limits : fonte;
  exigir(objeto(limites) && (limites.limit_id === undefined || limites.limit_id === "codex"), "rate_limits Codex inválido");
  function janela(dados, minutos) {
    exigir(dados?.window_minutes === minutos, "window_minutes esperado " + minutos);
    exigir(percentual(dados.used_percent), "used_percent inválido");
    const segundos = dados.resets_at;
    exigir(Number.isSafeInteger(segundos) && segundos > 0 && segundos < 253402300800, "resets_at inválido, esperado epoch em segundos");
    return { restantePct: 100 - dados.used_percent, resetEm: iso(segundos * 1000) };
  }
  return { agente: "codex", lidoEm, janela5h: janela(limites.primary, 300), semanal: janela(limites.secondary, 10080) };
}

export function recalibrarConversao(anterior, atual) {
  const falha = (motivo) => ({ ok: false, conversaoPpSemanalPorJanela: null, motivo });
  if (!texto(anterior?.agente) || anterior.agente !== atual?.agente) return falha("sem par do mesmo agente");
  for (const campo of ["janela5h", "semanal"]) {
    const a = anterior[campo];
    const b = atual[campo];
    const reset = instante(a?.resetEm);
    if (reset !== instante(b?.resetEm) || reset <= instante(atual.lidoEm)) return falha("reset ausente, alterado ou vencido");
    if (!percentual(a.restantePct) || !percentual(b.restantePct)) return falha("saldo inválido");
  }
  if (instante(anterior.lidoEm) >= instante(atual.lidoEm)) return falha("sem avanço no tempo");
  const queda = anterior.janela5h.restantePct - atual.janela5h.restantePct;
  const semanal = anterior.semanal.restantePct - atual.semanal.restantePct;
  if (queda < 5) return falha("queda de 5h inferior a 5 p.p.");
  if (semanal < 0) return falha("saldo semanal aumentou");
  return { ok: true, conversaoPpSemanalPorJanela: 100 * semanal / queda, motivo: null };
}

export function planejarReconsultas(avaliacao, agora) {
  const inicio = instante(agora);
  exigir(Number.isFinite(inicio), "agora inválido");
  const { agente, projecao, reset5hEm, estado } = avaliacao;
  const marcos = [];
  const cruzamento = instante(projecao?.cruzaPisoEm);
  for (const [min, motivo] of [[RECUPERACAO_MIN, "recuperacao-15min"], [ALERTA_MIN, "alerta-5min"], [0, "cruzamento"]]) {
    const em = cruzamento - min * 60000;
    if (em >= inicio) marcos.push({ agente, em: iso(em), motivo });
  }
  if (estado !== "livre" && instante(reset5hEm) > inicio) {
    marcos.push({ agente, em: iso(instante(reset5hEm)), motivo: "reset-janela" });
  }
  return marcos.sort(porData);
}

const vazio = () => ({ version: 1, agentes: {} });

function validarEstado(estado) {
  exigir(estado?.version === 1 && objeto(estado.agentes), "estado inválido ou versão desconhecida");
  for (const [nome, a] of Object.entries(estado.agentes)) {
    exigir(texto(nome) && ["livre", "recuperacao", "alerta", "bloqueado", "desconhecido"].includes(a?.estado),
      "estado de agente inválido");
    exigir(Array.isArray(a.amostras ?? []) && Array.isArray(a.eventos ?? []) &&
      (a.conversaoRecalibrada == null || (Number.isFinite(a.conversaoRecalibrada) && a.conversaoRecalibrada >= 0)),
    "histórico de agente inválido");
  }
  return estado;
}

function medirFrescor(leitura, agora, limite, anterior) {
  const lido = instante(leitura?.lidoEm);
  const idadeMin = Number.isFinite(lido) ? (instante(agora) - lido) / 60000 : null;
  let motivo = null;
  if (!leitura) motivo = "agente sem leitura";
  else if (idadeMin == null) motivo = "lidoEm ausente ou inválido";
  else if (idadeMin < 0) motivo = "lidoEm futuro";
  else if (idadeMin > limite) motivo = "leitura velha";
  else if (lido < instante(anterior?.lidoEm)) motivo = "leitura anterior à última persistida";
  return { ok: motivo == null, idadeMin, motivo };
}

function regularAgente(agente, leitura, tarefas, anterior, configurada, opcoes) {
  const { agora, idadeMaximaLeituraMin } = opcoes;
  const ultima = anterior.ultimaLeitura;
  const frescor = medirFrescor(leitura, agora, idadeMaximaLeituraMin, ultima);
  const valida = frescor.ok && [leitura.janela5h, leitura.semanal].every(
    (j) => percentual(j?.restantePct) && instante(j.resetEm) > instante(agora));
  const atual = valida ? {
    lidoEm: carimbo(leitura.lidoEm),
    janela5h: { restantePct: leitura.janela5h.restantePct, resetEm: carimbo(leitura.janela5h.resetEm) },
    semanal: { restantePct: leitura.semanal.restantePct, resetEm: carimbo(leitura.semanal.resetEm) },
  } : null;

  // O primeiro par válido pode fornecer a conversão mesmo partindo de desconhecido.
  const recalibrada = recalibrarConversao(ultima && { ...ultima, agente }, atual && { ...atual, agente });
  const [origem, usada] = [
    ["leitura", leitura?.conversaoPpSemanalPorJanela], ["configuracao", configurada],
    ["recalibracao", recalibrada.conversaoPpSemanalPorJanela], ["persistida", anterior.conversaoRecalibrada],
  ].find(([, valor]) => valor != null) ?? [null, null];

  // Mesmo sem subida visível do saldo, um reset separa duas séries de consumo.
  const mudou = atual && ultima && instante(ultima.janela5h.resetEm) !== instante(atual.janela5h.resetEm);
  const pontos = new Map();
  if (!mudou) for (const a of anterior.amostras ?? []) pontos.set(instante(a.em), a);
  if (atual) pontos.set(instante(atual.lidoEm), { em: atual.lidoEm, restante5hPct: atual.janela5h.restantePct });
  const amostras = [...pontos.values()].sort(porData).slice(-48);
  const dados = { ...leitura, agente, conversaoPpSemanalPorJanela: usada };
  if (dados.amostras === undefined && dados.taxaConsumoPctPorHora === undefined) dados.amostras = amostras;
  // Não projete consumo nem sinalize retomada com uma medição sem frescor.
  if (!frescor.ok) dados.lidoEm = null;
  const avaliacao = avaliarAgente(dados, opcoes);
  if (!frescor.ok) {
    avaliacao.motivos = ["frescor: " + frescor.motivo];
  }
  const transicao = transicionar(anterior, avaliacao, { agora });
  const estadoEfetivo = transicao.estado;
  const efetiva = { ...avaliacao, estado: estadoEfetivo };
  const despachos = tarefas.map((t) => {
    const decisao = podeDespachar(t, efetiva);
    if (!frescor.ok) decisao.motivo += " (frescor: " + frescor.motivo + ")";
    return { agente, ...decisao };
  });
  const degradacao = estadoEfetivo === "livre" ? [] :
    planejarDegradacao(tarefas, efetiva).map((acao) => ({ agente, ...acao }));
  const reconsultas = planejarReconsultas(efetiva, agora);
  return {
    resultado: { avaliacao, estadoEfetivo, frescor, conversao: { usada, origem, recalibrada },
      transicao, despachos, degradacao, reconsultas },
    memoria: {
      estado: estadoEfetivo, reset5hEm: avaliacao.reset5hEm ?? anterior.reset5hEm ?? null, atualizadoEm: agora,
      ultimaLeitura: atual ?? ultima ?? null, amostras,
      conversaoRecalibrada: recalibrada.conversaoPpSemanalPorJanela ?? anterior.conversaoRecalibrada ?? null,
      eventos: [...(anterior.eventos ?? []), ...transicao.eventos].slice(-50),
    },
  };
}

export function regularCiclo(entrada) {
  const { leituras, tarefas = [], conversoes = {}, idadeMaximaLeituraMin = 15 } = entrada;
  const agora = carimbo(entrada.agora, "agora");
  exigir(Array.isArray(leituras) && Array.isArray(tarefas) && objeto(conversoes), "leituras, tarefas ou conversoes inválidas");
  exigir(Number.isFinite(idadeMaximaLeituraMin) && idadeMaximaLeituraMin >= 0, "idadeMaximaLeituraMin inválida");
  const anterior = validarEstado(entrada.estadoAnterior ?? vazio());
  const estado = { version: 1, agentes: Object.assign(Object.create(null), anterior.agentes) };
  const agentes = Object.create(null);
  const grupos = new Map();
  function grupo(nome) {
    exigir(texto(nome) && !/[\r\n]/.test(nome), "agente inválido");
    if (!grupos.has(nome)) grupos.set(nome, { tarefas: [], indices: [] });
    return grupos.get(nome);
  }
  for (const leitura of leituras) {
    const g = grupo(leitura?.agente);
    exigir(!g.leitura, "leitura duplicada por agente");
    g.leitura = leitura;
  }
  tarefas.forEach((t, i) => {
    const g = grupo(t?.agente);
    g.tarefas.push(t);
    g.indices.push(i);
  });
  const saida = { agora, agentes, despachos: [], degradacao: [], reconsultas: [], eventos: [], log: [], estado, restrito: false };
  for (const [nome, g] of grupos) {
    const previo = Object.hasOwn(anterior.agentes, nome) ? anterior.agentes[nome] : {};
    const { resultado, memoria } = regularAgente(nome, g.leitura, g.tarefas, previo,
      Object.hasOwn(conversoes, nome) ? conversoes[nome] : undefined, { agora, idadeMaximaLeituraMin });
    agentes[nome] = resultado;
    estado.agentes[nome] = memoria;
    g.indices.forEach((i, j) => { saida.despachos[i] = resultado.despachos[j]; });
    saida.degradacao.push(...resultado.degradacao);
    saida.reconsultas.push(...resultado.reconsultas);
    saida.eventos.push(...resultado.transicao.eventos);
    saida.log.push(...resultado.transicao.log);
    if (resultado.estadoEfetivo !== "livre") saida.restrito = true;
  }
  saida.reconsultas.sort(porData);
  return saida;
}

export async function lerEstado(caminho) {
  try {
    return validarEstado(JSON.parse(await readFile(caminho, "utf8")));
  } catch (erro) {
    if (erro.code === "ENOENT") return vazio();
    throw erro;
  }
}

async function sobLock(caminho, executar) {
  await mkdir(dirname(caminho), { recursive: true });
  const lock = caminho + ".lock";
  let handle;
  for (let i = 0; i < 100 && !handle; i++) {
    try {
      handle = await open(lock, "wx");
    } catch (erro) {
      if (erro.code !== "EEXIST") throw erro;
      await esperar(20);
    }
  }
  exigir(handle, "estado ocupado em " + lock);
  try {
    return await executar();
  } finally {
    await handle.close();
    await rm(lock, { force: true });
  }
}

async function gravar(caminho, estado) {
  const json = JSON.stringify(validarEstado(estado), null, 2);
  const tmp = caminho + "." + process.pid + ".tmp";
  try {
    await writeFile(tmp, json + "\n", { mode: 0o600 });
    await rename(tmp, caminho);
  } finally {
    await rm(tmp, { force: true });
  }
}

export function salvarEstado(caminho, estado) {
  return sobLock(caminho, () => gravar(caminho, estado));
}

export function executarCicloPersistido(caminho, entrada) {
  // O lock inclui a leitura para que ciclos concorrentes não percam eventos.
  return sobLock(caminho, async () => {
    const estadoAnterior = await lerEstado(caminho);
    const resultado = regularCiclo({ ...entrada, estadoAnterior });
    await gravar(caminho, resultado.estado);
    return resultado;
  });
}

async function main([comando, ...args]) {
  const parsers = new Map([["agy", parseAgyUsage], ["claude", parseClaudeUsage], ["codex", parseCodexRateLimits]]);
  exigir(["parse", "ciclo"].includes(comando), "uso: parse --fonte agy|claude|codex --lido-em ISO ou ciclo [--estado caminho]");
  const campos = comando === "parse" ? ["file", "fonte", "lido-em"] : ["file", "estado"];
  const options = Object.fromEntries(campos.map((campo) => [campo, { type: "string" }]));
  const { values, tokens } = parseArgs({ args, options, tokens: true });
  exigir(tokens.length === Object.keys(values).length && Object.values(values).every(texto), "argumentos inválidos ou duplicados");
  const parser = parsers.get(values.fonte);
  if (comando === "parse") {
    exigir(parser, "fonte inválida");
    carimbo(values["lido-em"]);
  }
  const bruto = readFileSync(values.file ?? 0, "utf8");
  if (parser) return parser(bruto, { lidoEm: values["lido-em"] });
  const entrada = JSON.parse(bruto);
  exigir(objeto(entrada), "entrada inválida");
  if (entrada.agora === undefined) entrada.agora = new Date();
  const resultado = values.estado ? await executarCicloPersistido(values.estado, entrada) : regularCiclo(entrada);
  for (const linha of resultado.log) console.error(linha);
  process.exitCode = resultado.restrito ? 2 : 0;
  return resultado;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await main(process.argv.slice(2)), null, 2));
  } catch (erro) {
    console.log(JSON.stringify({ ok: false, erro: erro.message }));
    process.exitCode = 1;
  }
}
