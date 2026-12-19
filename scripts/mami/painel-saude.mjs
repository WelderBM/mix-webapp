// Painel auditável de saúde operacional MAMI (#695).
//
// Lógica pura: nenhuma função exportada lê relógio, disco ou rede; tudo entra
// por parâmetro. Fail-closed: entrada inválida lança TypeError/RangeError e
// nunca devolve "ok" ou percentual indevido.
//
// Regra central: percentual sem fórmula auditável (numerador, denominador e
// fórmula) é estimativa ou sem medição, nunca medição real.
//
// A CLI no fim do arquivo só roda quando o módulo é executado direto; é o único
// trecho que toca disco (leitura do JSON de entrada) e relógio (--agora padrão).
//
// Documentação: docs/mami/painel-saude.md

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// --- Constantes -------------------------------------------------------------

export const SLA_PARADA = Object.freeze({
  alertaMin: 5,
  recuperacaoMin: 15,
  paradaToleradaMin: 15,
  maxParadasToleradasDia: 1,
  tetoDiarioMin: 30,
  incidenteMin: 60,
  janelaRevertHoras: 48,
});

// Fórmulas dos percentuais e da taxa. As mesmas strings aparecem no doc; o
// teste de sincronia confere.
export const FORMULAS = Object.freeze({
  mergesPorDia: "mergesNaJanela / (janelaHoras / 24)",
  percentualRevert48h: "reverts48h / mergesNaJanela * 100",
  percentualTempoParado: "minutosParados / (janelaHoras * 60) * 100",
  percentualParadasDentroTolerancia: "paradasDentroTolerancia / numeroParadas * 100",
});

// Fórmulas descritivas das contagens e somas (também listadas no doc).
const FORMULAS_CONTAGEM = Object.freeze({
  mergesNaJanela: "contagem de merges com mergedAt na janela",
  reverts48h: "contagem de merges da janela com revertAt até 48h após mergedAt",
  numeroParadas: "contagem de paradas com trecho na janela (inicio <= agora e fim >= início da janela)",
  minutosParados: "soma, em minutos, da duração de cada parada recortada à janela",
  alertas: "contagem de paradas com duração recortada >= 5 min",
  recuperacoes: "contagem de paradas com duração recortada >= 15 min",
  incidentes: "contagem de paradas com duração recortada >= 60 min",
  paradasDentroTolerancia: "contagem de paradas com duração recortada <= 15 min",
});

const EXIBICAO_ESTIMATIVA = "estimativa (sem fórmula auditável)";
const EXIBICAO_SEM_MEDICAO = "sem medição";

const MS_POR_MINUTO = 60_000;
const MS_POR_HORA = 3_600_000;

// ISO 8601 estrito com fuso obrigatório. Date.parse sozinho aceita formato
// local e normaliza 30 de fevereiro, por isso a regex e a conferência dos
// componentes vêm antes.
const RE_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/;

// --- Validação --------------------------------------------------------------

function ehBissexto(ano) {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

function diasNoMes(ano, mes) {
  const dias = [31, ehBissexto(ano) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return dias[mes - 1];
}

function paraMs(valor, campo) {
  if (typeof valor !== "string") {
    throw new TypeError(`${campo}: timestamp ISO 8601 (string) obrigatório, recebido ${typeof valor}`);
  }
  const m = RE_TIMESTAMP.exec(valor);
  if (!m) {
    throw new TypeError(`${campo}: timestamp fora do ISO 8601 estrito com fuso: ${JSON.stringify(valor)}`);
  }
  const [, sAno, sMes, sDia, sHora, sMinuto, sSegundo, sFusoHora, sFusoMinuto] = m;
  const ano = Number(sAno);
  const mes = Number(sMes);
  const dia = Number(sDia);
  if (mes < 1 || mes > 12) {
    throw new RangeError(`${campo}: mês inválido em ${JSON.stringify(valor)}`);
  }
  if (dia < 1 || dia > diasNoMes(ano, mes)) {
    throw new RangeError(`${campo}: dia inválido para o mês em ${JSON.stringify(valor)}`);
  }
  if (Number(sHora) > 23 || Number(sMinuto) > 59 || (sSegundo !== undefined && Number(sSegundo) > 59)) {
    throw new RangeError(`${campo}: hora, minuto ou segundo inválido em ${JSON.stringify(valor)}`);
  }
  if (sFusoHora !== undefined && (Number(sFusoHora) > 23 || Number(sFusoMinuto) > 59)) {
    throw new RangeError(`${campo}: fuso inválido em ${JSON.stringify(valor)}`);
  }
  const ms = Date.parse(valor);
  if (!Number.isFinite(ms)) {
    throw new RangeError(`${campo}: timestamp não interpretável: ${JSON.stringify(valor)}`);
  }
  return ms;
}

function exigirObjeto(valor, campo) {
  if (valor === null || typeof valor !== "object" || Array.isArray(valor)) {
    throw new TypeError(`${campo}: objeto obrigatório`);
  }
}

function exigirArray(valor, campo) {
  if (!Array.isArray(valor)) {
    throw new TypeError(`${campo}: array obrigatório`);
  }
}

function exigirFinitoNaoNegativo(valor, campo) {
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    throw new TypeError(`${campo}: número finito obrigatório`);
  }
  if (valor < 0) {
    throw new RangeError(`${campo}: deve ser >= 0, recebido ${valor}`);
  }
}

function exigirInteiroNaoNegativo(valor, campo) {
  if (typeof valor !== "number" || !Number.isInteger(valor)) {
    throw new TypeError(`${campo}: inteiro obrigatório`);
  }
  if (valor < 0) {
    throw new RangeError(`${campo}: deve ser >= 0, recebido ${valor}`);
  }
}

// --- SLA de parada ----------------------------------------------------------

export function avaliarSlaParada(entrada) {
  exigirObjeto(entrada, "avaliarSlaParada");
  const { inicio, agora, paradasToleradasHoje = 0, minutosParadosHoje = 0 } = entrada;
  const inicioMs = paraMs(inicio, "inicio");
  const agoraMs = paraMs(agora, "agora");
  if (agoraMs < inicioMs) {
    throw new RangeError("agora deve ser >= inicio");
  }
  exigirInteiroNaoNegativo(paradasToleradasHoje, "paradasToleradasHoje");
  exigirFinitoNaoNegativo(minutosParadosHoje, "minutosParadosHoje");

  const minutosParado = (agoraMs - inicioMs) / MS_POR_MINUTO;
  const somaDiaMin = minutosParadosHoje + minutosParado;

  const alerta = minutosParado >= SLA_PARADA.alertaMin;
  const recuperacao = minutosParado >= SLA_PARADA.recuperacaoMin;
  const teto = somaDiaMin >= SLA_PARADA.tetoDiarioMin;
  const incidente = minutosParado >= SLA_PARADA.incidenteMin;

  const gatilhos = [];
  if (alerta) gatilhos.push("alerta-5min");
  if (recuperacao) gatilhos.push("recuperacao-15min");
  if (teto) gatilhos.push("teto-diario-30min");
  if (incidente) gatilhos.push("incidente-60min");

  let nivel = "ok";
  if (incidente) nivel = "incidente";
  else if (teto) nivel = "teto-diario";
  else if (recuperacao) nivel = "recuperacao";
  else if (alerta) nivel = "alerta";

  // Segunda parada tolerada no dia já nasce fora; estourar o teto somado também.
  const dentroTolerancia =
    minutosParado <= SLA_PARADA.paradaToleradaMin &&
    paradasToleradasHoje < SLA_PARADA.maxParadasToleradasDia &&
    somaDiaMin < SLA_PARADA.tetoDiarioMin;

  return Object.freeze({
    minutosParado,
    somaDiaMin,
    nivel,
    gatilhos: Object.freeze(gatilhos),
    dentroTolerancia,
  });
}

// --- Percentual auditável ---------------------------------------------------

export function percentualAuditavel(entrada) {
  exigirObjeto(entrada, "percentualAuditavel");
  const { numerador, denominador, formula, estimativa = false } = entrada;
  // Fail-closed: "true" (string) ou 1 não podem passar como "não é estimativa".
  if (typeof estimativa !== "boolean") {
    throw new TypeError("estimativa: booleano obrigatório quando informado");
  }
  const semFormula = typeof formula !== "string" || formula.trim() === "";
  if (estimativa === true || semFormula) {
    // Nunca devolve percentual numérico neste caminho.
    return Object.freeze({
      valor: null,
      rotulo: "estimativa",
      formula: null,
      numerador: numerador ?? null,
      denominador: denominador ?? null,
      exibicao: EXIBICAO_ESTIMATIVA,
    });
  }
  exigirFinitoNaoNegativo(numerador, "numerador");
  exigirFinitoNaoNegativo(denominador, "denominador");
  if (denominador === 0) {
    return Object.freeze({
      valor: null,
      rotulo: "sem-medicao",
      formula,
      numerador,
      denominador,
      exibicao: EXIBICAO_SEM_MEDICAO,
    });
  }
  const valor = (numerador / denominador) * 100;
  return Object.freeze({
    valor,
    rotulo: "medicao",
    formula,
    numerador,
    denominador,
    exibicao: `${valor.toFixed(1)}%`,
  });
}

// --- Painel -----------------------------------------------------------------

function metricaMedida({ nome, valor, unidade, formula, numerador, denominador, exibicao }) {
  return Object.freeze({ nome, valor, unidade, formula, numerador, denominador, rotulo: "medicao", exibicao });
}

function metricaContagem(nome, contagem, unidade) {
  return metricaMedida({
    nome,
    valor: contagem,
    unidade,
    formula: FORMULAS_CONTAGEM[nome],
    numerador: contagem,
    denominador: null,
    exibicao: String(contagem),
  });
}

function metricaPercentual(nome, argumentos) {
  const p = percentualAuditavel(argumentos);
  return Object.freeze({
    nome,
    valor: p.valor,
    unidade: "%",
    formula: p.formula,
    numerador: p.numerador,
    denominador: p.denominador,
    rotulo: p.rotulo,
    exibicao: p.exibicao,
  });
}

export function montarPainel(entrada) {
  exigirObjeto(entrada, "montarPainel");
  const { agora, janelaHoras = 48, merges = [], paradas = [], percentuaisExternos = [] } = entrada;
  const agoraMs = paraMs(agora, "agora");
  if (typeof janelaHoras !== "number" || !Number.isFinite(janelaHoras)) {
    throw new TypeError("janelaHoras: número finito obrigatório");
  }
  if (janelaHoras <= 0) {
    throw new RangeError(`janelaHoras: deve ser > 0, recebido ${janelaHoras}`);
  }
  exigirArray(merges, "merges");
  exigirArray(paradas, "paradas");
  exigirArray(percentuaisExternos, "percentuaisExternos");

  // Janela inclusiva nas duas pontas: [agora - janelaHoras, agora].
  const inicioJanelaMs = agoraMs - janelaHoras * MS_POR_HORA;
  const limiteRevertMs = SLA_PARADA.janelaRevertHoras * MS_POR_HORA;

  // Merges: todo timestamp é validado, mesmo fora da janela.
  let mergesNaJanela = 0;
  let reverts48h = 0;
  merges.forEach((merge, i) => {
    exigirObjeto(merge, `merges[${i}]`);
    const mergedMs = paraMs(merge.mergedAt, `merges[${i}].mergedAt`);
    let revertMs = null;
    if (merge.revertAt !== undefined && merge.revertAt !== null) {
      revertMs = paraMs(merge.revertAt, `merges[${i}].revertAt`);
      if (revertMs < mergedMs) {
        throw new RangeError(`merges[${i}].revertAt deve ser >= mergedAt`);
      }
    }
    if (mergedMs < inicioJanelaMs || mergedMs > agoraMs) return;
    mergesNaJanela += 1;
    if (revertMs !== null && revertMs - mergedMs <= limiteRevertMs) reverts48h += 1;
  });

  // Paradas: fim ausente/null = em curso até agora. Duração recortada à janela.
  let numeroParadas = 0;
  let msParados = 0;
  let alertas = 0;
  let recuperacoes = 0;
  let incidentes = 0;
  let paradasDentroTolerancia = 0;
  paradas.forEach((parada, i) => {
    exigirObjeto(parada, `paradas[${i}]`);
    const inicioMs = paraMs(parada.inicio, `paradas[${i}].inicio`);
    let fimMs;
    if (parada.fim === undefined || parada.fim === null) {
      fimMs = agoraMs;
      if (fimMs < inicioMs) {
        throw new RangeError(`paradas[${i}]: parada em curso com inicio depois de agora`);
      }
    } else {
      fimMs = paraMs(parada.fim, `paradas[${i}].fim`);
      if (fimMs < inicioMs) {
        throw new RangeError(`paradas[${i}].fim deve ser >= inicio`);
      }
    }
    // Conta se toca a janela (bordas inclusivas), inclusive com duração zero.
    if (inicioMs > agoraMs || fimMs < inicioJanelaMs) return;
    const recorteMs = Math.min(fimMs, agoraMs) - Math.max(inicioMs, inicioJanelaMs);
    numeroParadas += 1;
    msParados += recorteMs;
    if (recorteMs >= SLA_PARADA.alertaMin * MS_POR_MINUTO) alertas += 1;
    if (recorteMs >= SLA_PARADA.recuperacaoMin * MS_POR_MINUTO) recuperacoes += 1;
    if (recorteMs >= SLA_PARADA.incidenteMin * MS_POR_MINUTO) incidentes += 1;
    if (recorteMs <= SLA_PARADA.paradaToleradaMin * MS_POR_MINUTO) paradasDentroTolerancia += 1;
  });
  const minutosParados = msParados / MS_POR_MINUTO;

  const diasNaJanela = janelaHoras / 24;
  const mergesPorDia = mergesNaJanela / diasNaJanela;

  const metricas = Object.freeze({
    mergesNaJanela: metricaContagem("mergesNaJanela", mergesNaJanela, "merges"),
    mergesPorDia: metricaMedida({
      nome: "mergesPorDia",
      valor: mergesPorDia,
      unidade: "merges/dia",
      formula: FORMULAS.mergesPorDia,
      numerador: mergesNaJanela,
      denominador: diasNaJanela,
      exibicao: mergesPorDia.toFixed(2),
    }),
    reverts48h: metricaContagem("reverts48h", reverts48h, "reverts"),
    percentualRevert48h: metricaPercentual("percentualRevert48h", {
      numerador: reverts48h,
      denominador: mergesNaJanela,
      formula: FORMULAS.percentualRevert48h,
    }),
    numeroParadas: metricaContagem("numeroParadas", numeroParadas, "paradas"),
    minutosParados: metricaMedida({
      nome: "minutosParados",
      valor: minutosParados,
      unidade: "min",
      formula: FORMULAS_CONTAGEM.minutosParados,
      numerador: minutosParados,
      denominador: null,
      exibicao: minutosParados.toFixed(1),
    }),
    alertas: metricaContagem("alertas", alertas, "paradas"),
    recuperacoes: metricaContagem("recuperacoes", recuperacoes, "paradas"),
    incidentes: metricaContagem("incidentes", incidentes, "paradas"),
    paradasDentroTolerancia: metricaContagem("paradasDentroTolerancia", paradasDentroTolerancia, "paradas"),
    percentualTempoParado: metricaPercentual("percentualTempoParado", {
      numerador: minutosParados,
      denominador: janelaHoras * 60,
      formula: FORMULAS.percentualTempoParado,
    }),
    percentualParadasDentroTolerancia: metricaPercentual("percentualParadasDentroTolerancia", {
      numerador: paradasDentroTolerancia,
      denominador: numeroParadas,
      formula: FORMULAS.percentualParadasDentroTolerancia,
    }),
  });

  // Percentual vindo de fora sem fórmula vira "estimativa", nunca medição.
  const externos = Object.freeze(
    percentuaisExternos.map((item, i) => {
      exigirObjeto(item, `percentuaisExternos[${i}]`);
      if (typeof item.nome !== "string" || item.nome.trim() === "") {
        throw new TypeError(`percentuaisExternos[${i}].nome: string não-vazia obrigatória`);
      }
      const p = percentualAuditavel({
        numerador: item.numerador,
        denominador: item.denominador,
        formula: item.formula,
        estimativa: item.estimativa,
      });
      return Object.freeze({ nome: item.nome, ...p });
    }),
  );

  return Object.freeze({
    geradoEm: agora,
    janelaHoras,
    sla: SLA_PARADA,
    metricas,
    percentuaisExternos: externos,
  });
}

// --- Renderização -----------------------------------------------------------

function textoLinha(valor) {
  return String(valor).replace(/[\r\n]+/g, " ");
}

function celula(valor) {
  // Barra invertida primeiro: senão um "\" antes do "|" desfaz o escape.
  return textoLinha(valor).replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

// A exibição é derivada do rótulo: estimativa e sem medição nunca saem com
// número seguido de %, mesmo que o objeto recebido traga outra exibicao.
function exibicaoSegura(item, campo) {
  if (item.rotulo === "estimativa") return EXIBICAO_ESTIMATIVA;
  if (item.rotulo === "sem-medicao") return EXIBICAO_SEM_MEDICAO;
  if (item.rotulo === "medicao") {
    if (typeof item.formula !== "string" || item.formula.trim() === "") {
      throw new TypeError(`${campo}: medição sem fórmula auditável`);
    }
    if (typeof item.exibicao !== "string") {
      throw new TypeError(`${campo}: exibicao string obrigatória`);
    }
    return item.exibicao;
  }
  throw new TypeError(`${campo}: rótulo desconhecido ${JSON.stringify(item.rotulo)}`);
}

export function renderizarPainel(painel) {
  exigirObjeto(painel, "painel");
  exigirObjeto(painel.metricas, "painel.metricas");
  exigirArray(painel.percentuaisExternos, "painel.percentuaisExternos");
  if (typeof painel.geradoEm !== "string") {
    throw new TypeError("painel.geradoEm: string obrigatória");
  }
  if (typeof painel.janelaHoras !== "number" || !Number.isFinite(painel.janelaHoras)) {
    throw new TypeError("painel.janelaHoras: número finito obrigatório");
  }

  const linhas = [
    "# Painel de saúde operacional MAMI (#695)",
    "",
    `Gerado em: ${textoLinha(painel.geradoEm)}`,
    "",
    `Janela: ${painel.janelaHoras}h`,
    "",
    "| Métrica | Valor | Fórmula |",
    "| --- | --- | --- |",
  ];

  for (const [chave, metrica] of Object.entries(painel.metricas)) {
    exigirObjeto(metrica, `painel.metricas.${chave}`);
    const nome = typeof metrica.nome === "string" ? metrica.nome : chave;
    const exibicao = exibicaoSegura(metrica, `painel.metricas.${chave}`);
    const comUnidade =
      metrica.rotulo === "medicao" && typeof metrica.unidade === "string" && metrica.unidade !== "%"
        ? `${exibicao} ${metrica.unidade}`
        : exibicao;
    const formula = typeof metrica.formula === "string" ? metrica.formula : "sem fórmula";
    linhas.push(`| ${celula(nome)} | ${celula(comUnidade)} | ${celula(formula)} |`);
  }

  linhas.push("", "## Percentuais externos", "");
  if (painel.percentuaisExternos.length === 0) {
    linhas.push("- nenhum percentual externo informado");
  } else {
    painel.percentuaisExternos.forEach((externo, i) => {
      exigirObjeto(externo, `painel.percentuaisExternos[${i}]`);
      if (typeof externo.nome !== "string" || externo.nome.trim() === "") {
        throw new TypeError(`painel.percentuaisExternos[${i}].nome: string não-vazia obrigatória`);
      }
      const exibicao = exibicaoSegura(externo, `painel.percentuaisExternos[${i}]`);
      const sufixo = externo.rotulo === "medicao" ? ` — fórmula: ${textoLinha(externo.formula)}` : "";
      linhas.push(`- ${textoLinha(externo.nome)}: ${exibicao}${sufixo}`);
    });
  }

  linhas.push(
    "",
    "## SLAs de parada",
    "",
    `- alerta: ${SLA_PARADA.alertaMin} min de parada (reconhecer a parada)`,
    `- recuperação: ${SLA_PARADA.recuperacaoMin} min de parada (recuperação em curso; meta de recuperação)`,
    `- teto diário: ${SLA_PARADA.tetoDiarioMin} min somados no dia ` +
      `(máx. ${SLA_PARADA.maxParadasToleradasDia} parada tolerada/dia de até ${SLA_PARADA.paradaToleradaMin} min)`,
    `- incidente: ${SLA_PARADA.incidenteMin} min de parada (registro de incidente formal)`,
    `- janela de revert: ${SLA_PARADA.janelaRevertHoras}h após o merge`,
  );

  return `${linhas.join("\n")}\n`;
}

// --- CLI --------------------------------------------------------------------

const USO = "uso: node scripts/mami/painel-saude.mjs entrada.json [--agora <ISO>] [--janela-horas <n>]";
const CHAVES_ENTRADA = new Set(["merges", "paradas", "percentuaisExternos"]);

function lerArgumentos(args) {
  let arquivo;
  let agora;
  let janelaHoras;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--agora" || arg === "--janela-horas") {
      const valor = args[i + 1];
      if (valor === undefined || valor.startsWith("--")) {
        throw new Error(`${arg} exige um valor`);
      }
      i += 1;
      if (arg === "--agora") {
        if (agora !== undefined) throw new Error("--agora informado mais de uma vez");
        agora = valor;
      } else {
        if (janelaHoras !== undefined) throw new Error("--janela-horas informado mais de uma vez");
        const numero = Number(valor);
        if (valor.trim() === "" || !Number.isFinite(numero)) {
          throw new Error(`--janela-horas inválido: ${JSON.stringify(valor)}`);
        }
        janelaHoras = numero;
      }
    } else if (arg.startsWith("--")) {
      throw new Error(`opção desconhecida: ${arg}`);
    } else if (arquivo === undefined) {
      arquivo = arg;
    } else {
      throw new Error(`argumento a mais: ${arg}`);
    }
  }
  if (arquivo === undefined) {
    throw new Error("arquivo de entrada obrigatório");
  }
  return { arquivo, agora, janelaHoras };
}

function executarCli(args) {
  try {
    const { arquivo, agora, janelaHoras } = lerArgumentos(args);
    let bruto;
    try {
      bruto = readFileSync(arquivo, "utf8");
    } catch (erro) {
      throw new Error(`não foi possível ler ${arquivo}: ${erro.message}`);
    }
    let dados;
    try {
      dados = JSON.parse(bruto);
    } catch (erro) {
      throw new Error(`JSON inválido em ${arquivo}: ${erro.message}`);
    }
    if (dados === null || typeof dados !== "object" || Array.isArray(dados)) {
      throw new Error("entrada: o JSON deve ser um objeto { merges, paradas, percentuaisExternos }");
    }
    for (const chave of Object.keys(dados)) {
      if (!CHAVES_ENTRADA.has(chave)) {
        throw new Error(`entrada: chave desconhecida ${JSON.stringify(chave)}`);
      }
    }
    const painel = montarPainel({
      agora: agora ?? new Date().toISOString(),
      janelaHoras,
      merges: dados.merges,
      paradas: dados.paradas,
      percentuaisExternos: dados.percentuaisExternos,
    });
    const saida = renderizarPainel(painel);
    process.stdout.write(saida);
    return 0;
  } catch (erro) {
    process.stderr.write(`painel-saude: ${erro.message}\n${USO}\n`);
    return 2;
  }
}

const executadoDireto =
  typeof process.argv[1] === "string" && import.meta.url === pathToFileURL(process.argv[1]).href;

if (executadoDireto) {
  process.exitCode = executarCli(process.argv.slice(2));
}
