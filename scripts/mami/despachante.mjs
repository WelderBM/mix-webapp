import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { hojeBoaVista, validarPadraoJson } from "./padrao-operacional.mjs";
import { avaliarCiclo } from "./contrato-despacho.mjs";
import {
  ALERTA_MIN, RECUPERACAO_MIN, avaliarAgente, planejarDegradacao, podeDespachar, taxaConsumo, transicionar,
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
    if (campo === "janela5h" && reset === "" && leitura[campo].restantePct === 100) {
      leitura[campo].resetEm = iso(instante(lidoEm) + 5 * 3600000);
      leitura[campo].resetEstimado = true;
    }
    leituras.set(agente, leitura);
  }
  for (const l of leituras.values()) exigir(l.janela5h && l.semanal, "grupo agy incompleto");
  return [...leituras.values()];
}

function resetClaude(valor, lidoEm, horas) {
  const partes = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{1,2})(?::([0-5]\d))?(am|pm) \((UTC|GMT)\)$/.exec(valor);
  exigir(partes, "reset Claude inválido, esperado UTC/GMT");
  const [, nome, dia, hora, minuto = "0", periodo] = partes;
  const mes = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").indexOf(nome);
  exigir(mes >= 0 && +hora >= 1 && +hora <= 12, "mês ou hora Claude inválido");
  const ano = new Date(lidoEm).getUTCFullYear();
  for (const y of [ano - 1, ano, ano + 1]) {
    const data = new Date(Date.UTC(y, mes, +dia, +hora % 12 + (periodo === "pm" ? 12 : 0), +minuto));
    const delta = data.getTime() - instante(lidoEm);
    if (data.getUTCMonth() === mes && delta >= -120000 && delta <= horas * 3600000) return iso(data);
  }
  throw new Error("data de reset Claude inválida");
}

export function parseClaudeUsage(entrada, opcoes) {
  const lidoEm = carimbo(opcoes?.lidoEm);
  exigir(texto(entrada), "usage Claude vazio");
  const linhas = entrada.split(/\r?\n/).map((linha) => linha.trim());
  function janela(rotulo, duracao, horas) {
    const candidatas = linhas.filter((linha) => linha.startsWith(rotulo));
    exigir(candidatas.length === 1, rotulo + " ausente ou duplicado");
    const partes = /^ (\S+) used · (.+) · resets (.+)$/.exec(candidatas[0].slice(rotulo.length));
    exigir(partes && partes[2].endsWith(duracao), "formato inválido em " + rotulo);
    return { restantePct: 100 - numeroPct(partes[1]), resetEm: resetClaude(partes[3], lidoEm, horas) };
  }
  return {
    agente: "claude-code", lidoEm,
    janela5h: janela("Current session:", " of 5h", 5),
    semanal: janela("Current week (all models):", " of 7", 168),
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

function mesmaJanela(a, b) {
  const diferenca = Math.abs(instante(a?.resetEm) - instante(b?.resetEm));
  return diferenca <= 60000 && b.restantePct <= a.restantePct;
}

export function recalibrarConversao(anterior, atual) {
  const falha = (motivo) => ({ ok: false, conversaoPpSemanalPorJanela: null, motivo });
  if (!texto(anterior?.agente) || anterior.agente !== atual?.agente) return falha("sem par do mesmo agente");
  for (const campo of ["janela5h", "semanal"]) {
    const a = anterior[campo];
    const b = atual[campo];
    const reset = instante(a?.resetEm);
    if (!mesmaJanela(a, b) || Math.min(reset, instante(b.resetEm)) <= instante(atual.lidoEm)) return falha("reset ausente, alterado ou vencido");
    if (!percentual(a.restantePct) || !percentual(b.restantePct)) return falha("saldo inválido");
  }
  if (instante(anterior.lidoEm) >= instante(atual.lidoEm)) return falha("sem avanço no tempo");
  const queda = anterior.janela5h.restantePct - atual.janela5h.restantePct;
  const semanal = anterior.semanal.restantePct - atual.semanal.restantePct;
  if (queda < 5) return falha("queda de 5h inferior a 5 p.p.");
  if (semanal < 2) return falha("queda semanal inferior a 2 p.p.");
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
    if (min === RECUPERACAO_MIN && estado !== "livre") continue;
    if (min === ALERTA_MIN && ["alerta", "bloqueado"].includes(estado)) continue;
    if (em > inicio) marcos.push({ agente, em: iso(em), motivo });
  }
  if (estado !== "livre" && instante(reset5hEm) > inicio) {
    marcos.push({ agente, em: iso(instante(reset5hEm)), motivo: "reset-janela" });
  }
  return marcos.sort(porData);
}

const vazio = () => ({ version: 1, agentes: {} });

const estados = ["livre", "recuperacao", "alerta", "bloqueado", "desconhecido"];

function validarEstado(estado) {
  exigir(estado?.version === 1 && objeto(estado.agentes), "estado inválido ou versão desconhecida");
  const data = (v) => texto(v) && Number.isFinite(instante(v));
  for (const [nome, a] of Object.entries(estado.agentes)) {
    const validar = (campo, ok) => exigir(ok, "estado inválido em " + nome + "." + campo);
    validar("estado", texto(nome) && objeto(a) && estados.includes(a.estado));
    for (const campo of ["ultimaLeitura", "baseRecalibracao"]) {
      const l = a[campo];
      // Arquivos v1 anteriores à base longa ainda não têm esse campo.
      if (l === null || (campo === "baseRecalibracao" && l === undefined)) continue;
      validar(campo, objeto(l) && data(l.lidoEm) && ["janela5h", "semanal"].every((k) =>
        percentual(l[k]?.restantePct) && data(l[k].resetEm)));
    }
    validar("amostras", Array.isArray(a.amostras) && a.amostras.every((p) =>
      data(p?.em) && percentual(p.restante5hPct)));
    validar("eventos", Array.isArray(a.eventos) && a.eventos.every((e) =>
      data(e?.em) && e.agente === nome && texto(e.tipo) && texto(e.motivo) &&
      (e.de === null || estados.includes(e.de)) && estados.includes(e.para)));
    validar("reset5hEm", a.reset5hEm === null || data(a.reset5hEm));
    validar("atualizadoEm", data(a.atualizadoEm));
    validar("referenciaRecalibracao", !Object.hasOwn(a, "referenciaRecalibracao") ||
      a.referenciaRecalibracao === null || (Number.isFinite(a.referenciaRecalibracao) && a.referenciaRecalibracao > 0));
    validar("conversaoRecalibrada", a.conversaoRecalibrada == null || Number.isFinite(a.conversaoRecalibrada));
    if (a.conversaoRecalibrada != null && a.conversaoRecalibrada <= 0) {
      estado = { ...estado, agentes: { ...estado.agentes, [nome]: { ...a, conversaoRecalibrada: null } } };
    }
  }
  return estado;
}

function medirFrescor(leitura, agora, limite, tarefas) {
  const lido = instante(leitura?.lidoEm);
  const idadeMin = Number.isFinite(lido) ? (instante(agora) - lido) / 60000 : null;
  const estendidoPorDeclaracao = idadeMin != null && idadeMin >= 0 &&
    texto(leitura.semAtividadeDesde) && instante(leitura.semAtividadeDesde) <= lido &&
    !tarefas.some((t) => t.estado === "rodando");
  let motivo = null;
  if (!leitura) motivo = "agente sem leitura";
  else if (idadeMin == null) motivo = "lidoEm ausente ou inválido";
  else if (idadeMin < 0) motivo = "lidoEm futuro";
  else if (!estendidoPorDeclaracao && idadeMin > limite) motivo = "leitura velha";
  return { ok: motivo == null, idadeMin, motivo, estendidoPorDeclaracao };
}

// #704: contrato de despacho (#691) fiado no ciclo. Tarefa com `contrato`
// só é liberada se DoR, dono exclusivo e TTL também liberarem, além da
// cota. Com `exigirContrato`, tarefa sem contrato barra (fail-closed); é o
// modo que filas.mjs sempre usa, para nenhum despacho da fila contornar o
// contrato. Sem exigir e sem contrato, vale só a cota (consulta legada).
function decidirContrato(tarefa, agente, agora, exigirContrato) {
  if (tarefa.contrato === undefined) {
    return exigirContrato
      ? { liberado: false, estado: "sem-contrato", podeFechar: false,
          motivos: ["contrato de despacho ausente: sem DoR não despacha"],
          ttlMinutos: null, expiraEm: null, escalonar: false, destinoEscalonamento: null }
      : null;
  }
  const contrato = objeto(tarefa.contrato) ? tarefa.contrato : {};
  const despacho = objeto(contrato.despacho) ? contrato.despacho : null;
  const motivos = [];
  if (despacho?.dono !== agente) motivos.push("dono divergente do agente da tarefa");
  if (despacho?.id !== tarefa.id) motivos.push("id divergente da tarefa");
  const divergente = motivos.length > 0;
  const ciclo = avaliarCiclo({
    despacho, reservas: contrato.reservas, confirmacao: contrato.confirmacao,
    checkpoints: contrato.checkpoints, retorno: contrato.retorno, agora,
  });
  motivos.push(...ciclo.motivos);
  if (ciclo.estado === "fechado") motivos.push("contrato já fechado: redespacho exige despacho novo");
  return {
    liberado: !divergente && ciclo.podeDespachar && ciclo.estado !== "fechado",
    estado: ciclo.estado, podeFechar: ciclo.podeFechar, motivos,
    ttlMinutos: ciclo.ttlMinutos, expiraEm: ciclo.expiraEm,
    escalonar: ciclo.escalonar, destinoEscalonamento: ciclo.destinoEscalonamento,
  };
}

function regularAgente(agente, leitura, tarefas, anterior, configurada, opcoes) {
  const { agora, idadeMaximaLeituraMin } = opcoes;
  const ultima = anterior.ultimaLeitura;
  const atrasada = instante(leitura?.lidoEm) < instante(ultima?.lidoEm);
  if (atrasada) leitura = ultima;
  const frescor = medirFrescor(leitura, agora, idadeMaximaLeituraMin, tarefas);
  const valida = frescor.ok && [leitura.janela5h, leitura.semanal].every(
    (j) => percentual(j?.restantePct) && (frescor.estendidoPorDeclaracao ? Number.isFinite(instante(j.resetEm)) : instante(j.resetEm) > instante(agora)));
  const atual = valida ? {
    ...Object.fromEntries(["janelasAteResetSemanal", "janelasPorDia", "reservaSemanalPct",
      "taxaConsumoPctPorHora", "conversaoPpSemanalPorJanela", "amostras"]
      .filter((k) => Object.hasOwn(leitura, k)).map((k) => [k, leitura[k]])),
    lidoEm: carimbo(leitura.lidoEm),
    janela5h: { ...(leitura.janela5h.resetEstimado === true ? { resetEstimado: true } : {}),
      restantePct: leitura.janela5h.restantePct, resetEm: carimbo(leitura.janela5h.resetEm) },
    semanal: { restantePct: leitura.semanal.restantePct, resetEm: carimbo(leitura.semanal.resetEm) },
  } : null;

  const mudou = atual && ultima && !mesmaJanela(ultima.janela5h, atual.janela5h);
  let base = anterior.baseRecalibracao ?? ultima ?? null;
  const reiniciarBase = atual && (mudou || !base || ["janela5h", "semanal"].some((k) =>
    !mesmaJanela(base[k], atual[k])));
  if (reiniciarBase) base = atual;
  const persistida = anterior.conversaoRecalibrada;
  // null congela a ausência de semente. Só estados antigos omitem o campo.
  const referencia = reiniciarBase || !Object.hasOwn(anterior, "referenciaRecalibracao")
    ? persistida ?? (Number.isFinite(configurada) && configurada > 0 ? configurada : null)
    : anterior.referenciaRecalibracao;
  const nova = atual && (!ultima || (instante(atual.lidoEm) > instante(ultima.lidoEm) &&
    (atual.janela5h.restantePct !== ultima.janela5h.restantePct || atual.semanal.restantePct !== ultima.semanal.restantePct)));
  const recalibrada = recalibrarConversao(base && { ...base, agente }, nova ? { ...atual, agente } : null);
  if (recalibrada.ok && Number.isFinite(referencia) && referencia > 0) {
    recalibrada.conversaoPpSemanalPorJanela = Math.max(referencia / 2,
      Math.min(referencia * 2, recalibrada.conversaoPpSemanalPorJanela));
  }
  const [origem, usada] = [
    ["leitura", leitura?.conversaoPpSemanalPorJanela], ["recalibracao", recalibrada.conversaoPpSemanalPorJanela],
    ["persistida", persistida], ["configuracao", configurada],
  ].find(([, valor]) => valor != null) ?? [null, null];

  const pontos = new Map();
  if (!mudou) for (const a of anterior.amostras ?? []) pontos.set(instante(a.em), a);
  if (atual) pontos.set(instante(atual.lidoEm), { em: atual.lidoEm, restante5hPct: atual.janela5h.restantePct });
  const amostras = [...pontos.values()].sort(porData).slice(-48);
  const dados = { ...leitura, agente, conversaoPpSemanalPorJanela: usada };
  if (dados.amostras === undefined && dados.taxaConsumoPctPorHora === undefined) dados.amostras = amostras;
  // Só a cópia de avaliação recebe estimativas. O histórico conserva a medição.
  if (valida && frescor.estendidoPorDeclaracao) {
    dados.lidoEm = agora;
    for (const [campo, horas] of [["janela5h", 5], ["semanal", 168]]) {
      if (instante(dados[campo].resetEm) <= instante(agora)) {
        if (campo === "janela5h" && leitura.amostras === undefined) dados.amostras = [];
        dados[campo] = { restantePct: 100, resetEm: iso(instante(agora) + horas * 3600000), resetEstimado: true };
      }
    }
  } else if (valida && frescor.idadeMin > 0) {
    const taxa = dados.taxaConsumoPctPorHora === undefined
      ? taxaConsumo(dados.amostras, agora).pctPorHora : dados.taxaConsumoPctPorHora;
    if (Number.isFinite(taxa) && taxa > 0) {
      const gasto = taxa * frescor.idadeMin / 60;
      dados.janela5h = { ...dados.janela5h, restantePct: Math.max(0, dados.janela5h.restantePct - gasto) };
      if (Number.isFinite(usada) && usada > 0) {
        dados.semanal = { ...dados.semanal, restantePct: Math.max(0, dados.semanal.restantePct - gasto * usada / 100) };
      }
    }
  }
  // Não projete consumo nem sinalize retomada com uma medição sem frescor.
  if (!frescor.ok) dados.lidoEm = null;
  const avaliacao = avaliarAgente(dados, opcoes);
  if (dados.janela5h?.resetEstimado === true) avaliacao.reset5hEstimado = true;
  if (dados.semanal?.resetEstimado === true) avaliacao.resetSemanalEstimado = true;
  if (!frescor.ok) {
    avaliacao.motivos = ["frescor: " + frescor.motivo];
  }
  const manter = atrasada && (avaliacao.estado === "desconhecido" ||
    estados.indexOf(avaliacao.estado) <= estados.indexOf(anterior.estado));
  const transicao = manter
    ? { estado: avaliacao.estado === "desconhecido" ? "desconhecido" : anterior.estado, eventos: [], log: [] }
    : transicionar(anterior, avaliacao, { agora });
  const estadoEfetivo = transicao.estado;
  const efetiva = { ...avaliacao, estado: estadoEfetivo };
  let reservado = 0;
  const descontar = (saldo) => saldo == null ? null : saldo - reservado;
  const despachos = tarefas.map((t) => {
    const decisao = podeDespachar(t, {
      ...efetiva, restante5hPct: descontar(efetiva.restante5hPct),
      projecao: { ...efetiva.projecao, restanteNoReset5hPct: descontar(efetiva.projecao.restanteNoReset5hPct) },
    });
    // Só reservar margem após todas as verificações.
    const contrato = decidirContrato(t, agente, agora, opcoes.exigirContrato);
    if (contrato && !contrato.liberado) {
      decisao.motivo = "contrato: " + (contrato.motivos.join("; ") || contrato.estado) +
        " (cota: " + decisao.motivo + ")";
      decisao.permitido = false;
    } else if (contrato) {
      decisao.motivo += " + contrato liberado (" + contrato.estado + ")";
    }
    if (!opcoes.padrao.ok) {
      const { codigo, caminho } = opcoes.padrao.erros[0];
      decisao.permitido = false;
      decisao.motivo = "padrão operacional: " + codigo + " em " + caminho;
    }
    if (decisao.permitido) reservado += t.custoEstimadoPct ?? 0;
    if (!frescor.ok) decisao.motivo += " (frescor: " + frescor.motivo + ")";
    return { agente, ...decisao, contrato };
  });
  const degradacao = estadoEfetivo === "livre" ? [] :
    planejarDegradacao(tarefas, efetiva).map((acao) => ({ agente, ...acao }));
  const reconsultas = planejarReconsultas(efetiva, agora);
  return {
    resultado: { avaliacao, estadoEfetivo, frescor, conversao: { usada, origem, recalibrada },
      transicao, despachos, degradacao, reconsultas },
    memoria: manter ? anterior : {
      baseRecalibracao: base, referenciaRecalibracao: referencia,
      estado: estadoEfetivo, reset5hEm: avaliacao.reset5hEm ?? anterior.reset5hEm ?? null, atualizadoEm: agora,
      ultimaLeitura: atual ?? ultima ?? null, amostras,
      conversaoRecalibrada: recalibrada.conversaoPpSemanalPorJanela ?? anterior.conversaoRecalibrada ?? null,
      eventos: [...(anterior.eventos ?? []), ...transicao.eventos].slice(-50),
    },
  };
}

function verificarPadrao(texto, agora) {
  if (texto == null) return { ok: false, erros: [{ codigo: "padrao-ausente", caminho: "$" }] };
  const validacao = validarPadraoJson(texto, { hoje: hojeBoaVista(instante(agora)) });
  if (!validacao.ok) return validacao;
  return { ok: true, versao: validacao.dados.versao, sha256: createHash("sha256").update(texto).digest("hex") };
}

export function regularCiclo(entrada) {
  const { leituras, tarefas = [], conversoes = {}, idadeMaximaLeituraMin = 15, exigirContrato = false } = entrada;
  const agora = carimbo(entrada.agora, "agora");
  const padrao = verificarPadrao(entrada.padraoTexto, agora);
  exigir(Array.isArray(leituras) && Array.isArray(tarefas) && objeto(conversoes), "leituras, tarefas ou conversoes inválidas");
  exigir(typeof exigirContrato === "boolean", "exigirContrato deve ser booleano");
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
  const saida = { agora, padrao, agentes, despachos: [], degradacao: [], reconsultas: [], eventos: [], log: [], estado, restrito: !padrao.ok };
  for (const [nome, g] of grupos) {
    const previo = Object.hasOwn(anterior.agentes, nome) ? anterior.agentes[nome] : {};
    const { resultado, memoria } = regularAgente(nome, g.leitura, g.tarefas, previo,
      Object.hasOwn(conversoes, nome) ? conversoes[nome] : undefined, { agora, idadeMaximaLeituraMin, exigirContrato, padrao });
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

async function removerOrfao(lock) {
  try {
    const info = await stat(lock);
    const bruto = await readFile(lock, "utf8");
    let dono;
    try { dono = JSON.parse(bruto); } catch { /* criação interrompida */ }
    const idade = Date.now() - info.mtimeMs;
    if (idade <= 600000 && Number.isSafeInteger(dono?.pid) && dono.pid > 0) {
      if (texto(dono.hostname) && dono.hostname !== hostname()) return;
      try {
        process.kill(dono.pid, 0);
        return;
      } catch (erro) {
        if (erro.code !== "ESRCH") return;
      }
    } else if (idade < 30000) return;
    const atual = await stat(lock);
    if (atual.ino === info.ino && atual.ctimeMs === info.ctimeMs) await rm(lock);
  } catch (erro) {
    if (erro.code !== "ENOENT") throw erro;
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
      await removerOrfao(lock);
      await esperar(20);
    }
  }
  exigir(handle, "estado ocupado em " + lock);
  const token = JSON.stringify({ pid: process.pid, hostname: hostname(), em: iso(Date.now()) });
  try {
    await handle.writeFile(token);
    return await executar();
  } finally {
    await handle.close();
    // O teto pode ter transferido o lock a outro ciclo.
    try {
      if (await readFile(lock, "utf8") === token) await rm(lock, { force: true });
    } catch (erro) {
      if (erro.code !== "ENOENT") throw erro;
    }
  }
}

async function gravar(caminho, estado) {
  const json = JSON.stringify(validarEstado(estado), null, 2);
  const tmp = caminho + "." + process.pid + "." + randomUUID() + ".tmp";
  try {
    const arquivo = await open(tmp, "w", 0o600);
    try {
      await arquivo.writeFile(json + "\n");
      await arquivo.sync();
    } finally {
      await arquivo.close();
    }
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
