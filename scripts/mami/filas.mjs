/**
 * Motor local de despacho (#690) ligado ao ciclo do despachante (#698) e
 * ao contrato de despacho (#691) em #704: `despachar` só marca a frente
 * como despachada se `regularCiclo` liberar cota/frescor E o contrato
 * liberar DoR/dono/TTL; `concluir` só fecha com retorno e evidências que o
 * contrato aceita, gravando a mesma evidência no item da fila e no log do
 * contrato. Sem regulação/contrato, barra (fail-closed): nenhum caminho
 * de despacho da fila — função ou CLI — contorna ciclo nem contrato.
 * Não inicia agentes, não faz merge, não usa secrets nem workflows.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { VERSAO_LOG, avaliarCiclo, formatarLog } from "./contrato-despacho.mjs";
import { regularCiclo } from "./despachante.mjs";

const FILAS = ["issues", "merges"];
const ESTADOS = ["aguardando", "despachada", "bloqueada", "concluida"];

function exigir(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem);
}

function validarNome(nome) {
  exigir(FILAS.includes(nome), "fila deve ser issues ou merges");
}

function validarRef(ref) {
  exigir(Number.isSafeInteger(ref) && ref > 0, "ref deve ser inteiro positivo");
}

function texto(valor, campo) {
  exigir(typeof valor === "string" && valor.trim(), campo + " deve ser texto não vazio");
  return valor.trim();
}

function isValidIsoTimestamp(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi, sec] = m.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return (
    date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d && h < 24 && mi < 60 && sec < 60 &&
    !Number.isNaN(Date.parse(value))
  );
}

export function validarItem(nome, item) {
  validarNome(nome);
  exigir(item != null && typeof item === "object", "item inválido");
  validarRef(item.ref);
  exigir(ESTADOS.includes(item.estado), "estado inválido");
  for (const campo of ["agente", "branch", "motivo"]) {
    if (campo in item) texto(item[campo], campo);
  }
  if (nome === "merges" || "headSha" in item) {
    exigir(typeof item.headSha === "string" && /^[a-f\d]{40}$/i.test(item.headSha),
      "headSha deve ter 40 caracteres hexadecimais");
  }
  const concluida = item.estado === "concluida";
  const consumida = concluida || item.estado === "despachada";
  exigir(("motivo" in item) === (item.estado === "bloqueada"), "motivo incompatível com estado");
  if (item.estado !== "bloqueada") {
    exigir(("despachadoEm" in item) === consumida, "despachadoEm incompatível com estado");
  }
  exigir(("concluidoEm" in item) === concluida, "concluidoEm incompatível com estado");
  // Registro do contrato (#704): só existe após despacho regulado e a
  // evidência da conclusão é a mesma aceita pelo contrato.
  if ("contrato" in item) {
    exigir("despachadoEm" in item, "contrato sem despacho");
    const contrato = item.contrato;
    exigir(contrato != null && typeof contrato === "object" && !Array.isArray(contrato),
      "contrato inválido");
    for (const campo of ["id", "dono"]) {
      exigir(typeof contrato[campo] === "string" && contrato[campo].trim() &&
        contrato[campo] === contrato[campo].trim(), "contrato." + campo + " inválido");
    }
    for (const campo of ["despachadoEm", "expiraEm"]) {
      exigir(typeof contrato[campo] === "string" && isValidIsoTimestamp(contrato[campo]),
        "contrato." + campo + " deve ser data ISO real");
    }
    // Porte e aceite aprovados no despacho ficam vinculados: concluir não
    // pode trocar o TTL nem encolher o aceite depois (revisão #705).
    exigir(["pequena", "media", "grande"].includes(contrato.porte), "contrato.porte inválido");
    exigir(Array.isArray(contrato.aceiteIds) && contrato.aceiteIds.length > 0 &&
      contrato.aceiteIds.every((id) => typeof id === "string" && id.trim() && id === id.trim()),
      "contrato.aceiteIds inválido");
  }
  if ("evidencias" in item) {
    exigir(concluida, "evidencias só em item concluída");
    exigir(Array.isArray(item.evidencias) && item.evidencias.length > 0, "evidencias inválidas");
    for (const evidencia of item.evidencias) {
      exigir(evidencia != null && typeof evidencia === "object", "evidencia inválida");
      texto(evidencia.aceiteId, "evidencias.aceiteId");
      texto(evidencia.evidencia, "evidencias.evidencia");
    }
  }
  let anterior = -Infinity;
  for (const campo of ["enfileiradoEm", "despachadoEm", "concluidoEm"]) {
    if (campo !== "enfileiradoEm" && !(campo in item)) continue;
    const valor = item[campo];
    exigir(typeof valor === "string" && isValidIsoTimestamp(valor) && Date.parse(valor) >= anterior,
      campo + " deve ser data ISO real em ordem cronológica");
    anterior = Date.parse(valor);
  }
  return item;
}

function validarFila(nome, itens) {
  validarNome(nome);
  exigir(Array.isArray(itens), "itens inválidos");
  const ativas = new Set();
  let despachadas = 0;
  for (const item of itens) {
    validarItem(nome, item);
    exigir(!ativas.has(item.ref), "ref ativa duplicada ou histórico fora de ordem");
    if (item.estado !== "concluida") ativas.add(item.ref);
    if (item.estado === "despachada") despachadas++;
  }
  exigir(nome !== "merges" || despachadas <= 1, "merge já despachada");
  return itens;
}

export function enfileirar(nome, itens, dados, agora = new Date()) {
  const item = { ref: dados.ref, estado: "aguardando", enfileiradoEm: agora.toISOString() };
  for (const campo of ["agente", "branch"]) {
    if (dados[campo] !== undefined) item[campo] = texto(dados[campo], campo);
  }
  if (dados.headSha !== undefined) {
    item.headSha = typeof dados.headSha === "string" ? dados.headSha.toLowerCase() : dados.headSha;
  }
  return { itens: validarFila(nome, [...itens, item]), item };
}

export function proxima(itens) {
  return itens.find((item) => item.estado === "aguardando") ?? null;
}

export function resumir(itens) {
  const resumo = { aguardando: 0, despachada: 0, bloqueada: 0, concluida: 0, bloqueadas: [] };
  for (const item of itens) {
    resumo[item.estado]++;
    if (item.estado === "bloqueada") resumo.bloqueadas.push(item);
  }
  return resumo;
}

function trocar(nome, itens, alvo, novo) {
  return validarFila(nome, itens.map((item) => item === alvo ? novo : item));
}

const objeto = (valor) => valor != null && typeof valor === "object" && !Array.isArray(valor);

// Despacho regulado (#704): consulta o ciclo antes de marcar a fila.
// `regulacao` = { padraoTexto, leituras, conversoes?, estadoAnterior?,
// idadeMaximaLeituraMin?, tarefa: { prioridade, custoEstimadoPct?, tipo?,
// essencial? }, contrato: { despacho, reservas?, confirmacao?,
// checkpoints?, retorno? } }. O contrato é obrigatório e o ciclo roda com
// exigirContrato: cota/frescor e DoR/dono/TTL precisam liberar juntos.
// `despacho.despachadoEm` ausente é carimbado com `agora`; presente, vale
// como está e o TTL/SLA do contrato pode barrar. Devolve a decisão, o
// estado do ciclo para o coordenador persistir e a linha de log do
// contrato; barrado, lança sem tocar nos itens.
export function despachar(nome, itens, { ref, agente, regulacao } = {}, agora = new Date()) {
  validarFila(nome, itens);
  const alvo = proxima(itens);
  exigir(alvo != null, "nenhum item aguardando");
  if (ref !== undefined) exigir(ref === alvo.ref, "despacho fora de ordem");
  exigir(objeto(regulacao),
    "despacho sem regulação: informe regulacao {leituras, tarefa, contrato}");
  exigir(objeto(regulacao.contrato) && objeto(regulacao.contrato.despacho),
    "regulacao.contrato.despacho obrigatório (DoR #691)");
  const despacho = { ...regulacao.contrato.despacho };
  if (despacho.despachadoEm === undefined) despacho.despachadoEm = agora.toISOString();
  exigir(despacho.issue === alvo.ref, "contrato.issue divergente da ref da fila");
  for (const campo of ["id", "dono"]) {
    exigir(typeof despacho[campo] === "string" && despacho[campo].trim() &&
      despacho[campo] === despacho[campo].trim(),
      "contrato." + campo + " inválido (texto sem espaço nas pontas)");
  }
  if (agente !== undefined) {
    exigir(texto(agente, "agente") === despacho.dono, "agente divergente do dono do contrato");
  }
  if (alvo.agente !== undefined) {
    exigir(alvo.agente === despacho.dono, "agente enfileirado divergente do dono do contrato");
  }
  // Só campos de despacho novo: `estado: "rodando"` e afins não entram,
  // para a regulação não avaliar frente aguardando como já em execução.
  const tarefa = { id: despacho.id, agente: despacho.dono, contrato: { ...regulacao.contrato, despacho } };
  if (objeto(regulacao.tarefa)) {
    for (const campo of ["prioridade", "custoEstimadoPct", "tipo", "essencial"]) {
      if (regulacao.tarefa[campo] !== undefined) tarefa[campo] = regulacao.tarefa[campo];
    }
  }
  const ciclo = regularCiclo({
    agora, padraoTexto: regulacao.padraoTexto, leituras: regulacao.leituras, tarefas: [tarefa],
    conversoes: regulacao.conversoes, estadoAnterior: regulacao.estadoAnterior,
    idadeMaximaLeituraMin: regulacao.idadeMaximaLeituraMin, exigirContrato: true,
  });
  const decisao = ciclo.despachos[0];
  if (!decisao.permitido) {
    // A negativa também devolve o estado do ciclo (histerese) no erro,
    // para o coordenador persistir mesmo quando nada foi despachado.
    const erro = new Error("despacho barrado: " + decisao.motivo);
    erro.ciclo = { decisao, padrao: ciclo.padrao, estado: ciclo.estado, restrito: ciclo.restrito };
    throw erro;
  }
  const item = {
    ...alvo, estado: "despachada", despachadoEm: agora.toISOString(), agente: despacho.dono,
    contrato: {
      id: despacho.id, dono: despacho.dono, porte: despacho.porte,
      aceiteIds: despacho.aceite.map((itemAceite) => itemAceite.id),
      despachadoEm: despacho.despachadoEm, expiraEm: decisao.contrato.expiraEm,
    },
  };
  const log = formatarLog({
    versao: VERSAO_LOG, tipo: "despacho", id: despacho.id, dono: despacho.dono,
    em: despacho.despachadoEm, issue: despacho.issue, porte: despacho.porte,
    arquivos: despacho.arquivos, tentativa: despacho.tentativa,
  });
  exigir(log != null, "log do contrato inválido para o despacho liberado");
  return {
    itens: trocar(nome, itens, alvo, item), proxima: item,
    bloqueadas: resumir(itens).bloqueadas,
    ciclo: { decisao, padrao: ciclo.padrao, estado: ciclo.estado, restrito: ciclo.restrito },
    contrato: decisao.contrato, log: [log],
  };
}

function localizar(nome, itens, ref, estados) {
  validarFila(nome, itens);
  validarRef(ref);
  const alvo = itens.find((item) => item.ref === ref && estados.includes(item.estado));
  exigir(alvo != null, "ref ausente ou estado incompatível para #" + ref);
  return alvo;
}

export function bloquear(nome, itens, ref, motivo) {
  const alvo = localizar(nome, itens, ref, ["aguardando", "despachada"]);
  const item = { ...alvo, estado: "bloqueada", motivo: texto(motivo, "motivo") };
  return { itens: trocar(nome, itens, alvo, item), item };
}

export function desbloquear(nome, itens, ref) {
  const alvo = localizar(nome, itens, ref, ["bloqueada"]);
  const item = { ...alvo, estado: "aguardando" };
  delete item.motivo;
  delete item.despachadoEm;
  // O contrato do despacho anterior não vale para o próximo: redespachar
  // exige regulação e DoR novos.
  if ("contrato" in alvo) delete item.agente;
  delete item.contrato;
  delete item.evidencias;
  return { itens: trocar(nome, itens, alvo, item), item };
}

// Conclusão regulada (#704): só fecha se o contrato aceitar o retorno com
// evidência para todo o aceite, dentro do TTL e após a confirmação de
// início (`avaliarCiclo` podeFechar). A mesma evidência fica no item da
// fila e na linha `retorno` do log do contrato, sem divergência; barrada,
// lança sem tocar nos itens. `contrato` = { despacho, reservas?,
// confirmacao, checkpoints?, retorno: { evidencias, resultado?,
// retornadoEm?, id?, dono? } } — id/dono/resultado/retornadoEm ausentes
// assumem o despacho, "concluido" e `agora`; divergentes barram.
// A próxima só é despachada na mesma gravação com `regulacaoProxima`
// liberada pelo ciclo e pelo contrato dela; sem regulação ou com negativa,
// a conclusão fica registrada e a próxima é segurada aguardando, com o
// motivo em `proximaSegurada` — concluir nunca contorna a regulação.
export function concluir(nome, itens, { ref, headSha, segurarProxima = false, contrato, regulacaoProxima }, agora = new Date()) {
  const alvo = localizar(nome, itens, ref, ["despachada"]);
  if (nome === "merges") {
    exigir(typeof headSha === "string" && headSha.toLowerCase() === alvo.headSha.toLowerCase(),
      "headSha diferente do enfileirado");
  }
  exigir(objeto(contrato) && objeto(contrato.despacho),
    "conclusão sem contrato: informe contrato {despacho, confirmacao, retorno com evidencias}");
  const despacho = contrato.despacho;
  exigir(despacho.issue === ref, "contrato.issue divergente da ref da fila");
  if (alvo.contrato !== undefined) {
    const aceiteIds = Array.isArray(despacho.aceite)
      ? despacho.aceite.map((itemAceite) => itemAceite?.id) : [];
    exigir(despacho.id === alvo.contrato.id && despacho.dono === alvo.contrato.dono &&
      despacho.despachadoEm === alvo.contrato.despachadoEm &&
      despacho.porte === alvo.contrato.porte &&
      JSON.stringify(aceiteIds) === JSON.stringify(alvo.contrato.aceiteIds),
      "contrato divergente do registrado no despacho");
  }
  if (alvo.agente !== undefined) {
    exigir(despacho.dono === alvo.agente, "dono do contrato divergente do agente despachado");
  }
  const retorno = {
    id: despacho.id, dono: despacho.dono, resultado: "concluido",
    retornadoEm: agora.toISOString(),
    ...(objeto(contrato.retorno) ? contrato.retorno : {}),
  };
  const cicloContrato = avaliarCiclo({
    despacho, reservas: contrato.reservas, confirmacao: contrato.confirmacao,
    checkpoints: contrato.checkpoints, retorno, agora: agora.toISOString(),
  });
  if (alvo.contrato !== undefined) {
    exigir(cicloContrato.expiraEm === alvo.contrato.expiraEm,
      "contrato divergente do registrado no despacho");
  }
  exigir(cicloContrato.podeFechar,
    "conclusão barrada pelo contrato: " + cicloContrato.motivos.join("; "));
  const evidencias = retorno.evidencias.map(
    (evidencia) => ({ aceiteId: evidencia.aceiteId, evidencia: evidencia.evidencia }));
  // Log do contrato: início e checkpoints válidos (os ignorados pelo
  // contrato não entram) e o retorno com a mesma evidência da fila.
  const log = [];
  const registrar = (evento) => {
    const linha = formatarLog(evento);
    if (linha != null) log.push(linha);
    return linha;
  };
  if (contrato.confirmacao !== undefined && contrato.confirmacao !== null) {
    registrar({
      versao: VERSAO_LOG, tipo: "inicio", id: despacho.id, dono: despacho.dono,
      em: contrato.confirmacao.confirmadoEm,
    });
  }
  const inicioEm = contrato.confirmacao?.confirmadoEm ?? despacho.despachadoEm;
  for (const checkpoint of Array.isArray(contrato.checkpoints) ? contrato.checkpoints : []) {
    // Só checkpoint deste despacho/dono e dentro da janela entra no log;
    // os ignorados pelo contrato não são forjados sob esta frente.
    const emMs = objeto(checkpoint) ? Date.parse(checkpoint.em) : NaN;
    if (!objeto(checkpoint) || checkpoint.id !== despacho.id ||
        checkpoint.dono !== despacho.dono ||
        !(emMs >= Date.parse(inicioEm) && emMs <= Date.parse(retorno.retornadoEm))) continue;
    registrar({
      versao: VERSAO_LOG, tipo: "checkpoint", id: despacho.id, dono: despacho.dono,
      em: checkpoint.em, nota: checkpoint.nota,
    });
  }
  const linhaRetorno = registrar({
    versao: VERSAO_LOG, tipo: "retorno", id: despacho.id, dono: despacho.dono,
    em: retorno.retornadoEm, resultado: retorno.resultado, evidencias,
  });
  exigir(linhaRetorno != null, "log do contrato inválido para a conclusão aceita");
  const contratoConcluido = {
    estado: cicloContrato.estado, podeFechar: true, motivos: cicloContrato.motivos,
    ttlMinutos: cicloContrato.ttlMinutos, expiraEm: cicloContrato.expiraEm, evidencias,
  };
  const concluida = {
    ...alvo, estado: "concluida", concluidoEm: retorno.retornadoEm, evidencias,
  };
  const novas = trocar(nome, itens, alvo, concluida);
  const segurada = (motivo, cicloEstado = null) => ({
    itens: novas, concluida, filaVazia: false, proxima: null,
    bloqueadas: resumir(novas).bloqueadas, contrato: contratoConcluido, log,
    logProxima: [],
    proximaSegurada: { ref: proxima(novas).ref, motivo, cicloEstado },
  });
  // Um único resultado para persistir, sem janela entre liberar e ocupar a vaga.
  if (!segurarProxima && proxima(novas) != null) {
    if (regulacaoProxima === undefined) {
      return segurada("sem regulação da próxima: concluir não despacha sem ciclo nem contrato");
    }
    try {
      const despachoProxima = despachar(nome, novas, { regulacao: regulacaoProxima }, agora);
      return {
        concluida, filaVazia: false, ...despachoProxima,
        contrato: contratoConcluido, log, logProxima: despachoProxima.log,
        proximaSegurada: null,
      };
    } catch (erro) {
      return segurada(erro.message, erro.ciclo?.estado ?? null);
    }
  }
  const filaVazia = novas.every(item => item.estado === "concluida");
  return {
    itens: novas, concluida, filaVazia, proxima: null,
    bloqueadas: resumir(novas).bloqueadas, contrato: contratoConcluido, log,
    logProxima: [], proximaSegurada: null,
  };
}

export function auditar(filas, despachosReais) {
  exigir(Array.isArray(despachosReais), "lista de despachos inválida");
  const consumo = new Map();
  for (const nome of FILAS) {
    for (const item of validarFila(nome, filas[nome])) {
      if (item.despachadoEm == null) continue;
      const chave = nome + ":" + item.ref;
      consumo.set(chave, (consumo.get(chave) ?? 0) + 1);
    }
  }
  const foraDaFila = despachosReais.filter(({ fila, ref }) => {
    validarNome(fila);
    validarRef(ref);
    const chave = fila + ":" + ref;
    const restantes = consumo.get(chave) ?? 0;
    if (restantes === 0) return true;
    consumo.set(chave, restantes - 1);
    return false;
  });
  const total = despachosReais.length;
  const dentro = total - foraDaFila.length;
  const operacionalPercent = total > 0 && dentro === total ? 100 : 0;
  return { operacionalPercent, dentro, total, fracao: dentro + "/" + total, foraDaFila };
}

export function caminhos(dir = process.env.MAMI_FILAS_DIR, cwd = process.cwd()) {
  let base;
  if (dir != null) {
    base = path.resolve(cwd, texto(dir, "diretório"));
  } else {
    let common;
    try {
      common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"],
        { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      throw new Error("git-common-dir indisponível, informe --dir ou MAMI_FILAS_DIR");
    }
    exigir(path.isAbsolute(common), "git-common-dir inválido");
    base = path.join(common, "mami-filas");
  }
  return { issues: path.join(base, "issues.json"), merges: path.join(base, "merges.json") };
}

export async function ler(arquivos, nome) {
  validarNome(nome);
  let bruto;
  try {
    bruto = await readFile(arquivos[nome], "utf8");
  } catch (erro) {
    if (erro.code === "ENOENT") return [];
    throw erro;
  }
  let registro;
  try {
    registro = JSON.parse(bruto);
  } catch {
    throw new Error("JSON corrompido em " + arquivos[nome]);
  }
  exigir(registro?.version === 1, "versão de fila desconhecida");
  return validarFila(nome, registro.itens);
}

async function sobLock(arquivos, executar) {
  const dir = path.dirname(arquivos.issues);
  exigir(path.dirname(arquivos.merges) === dir, "diretórios divergentes");
  await mkdir(dir, { recursive: true });
  const lock = path.join(dir, ".filas.lock");
  let handle;
  for (let i = 0; i < 100 && handle == null; i++) {
    try {
      handle = await open(lock, "wx");
    } catch (erro) {
      if (erro.code !== "EEXIST") throw erro;
      await esperar(25);
    }
  }
  exigir(handle != null, "filas ocupadas em " + lock);
  try {
    const filas = {};
    for (const nome of FILAS) {
      try {
        await writeFile(arquivos[nome], '{"version":1,"itens":[]}\n', { flag: "wx" });
      } catch (erro) {
        if (erro.code !== "EEXIST") throw erro;
      }
    }
    for (const nome of FILAS) filas[nome] = await ler(arquivos, nome);
    return await executar(filas);
  } finally {
    await handle.close();
    await rm(lock);
  }
}

export function atualizar(arquivos, nome, transformar) {
  validarNome(nome);
  return sobLock(arquivos, async (filas) => {
    const resultado = transformar(filas[nome]);
    const registro = { version: 1, itens: validarFila(nome, resultado.itens) };
    const arquivo = arquivos[nome];
    const tmp = arquivo + ".tmp-" + process.pid + "-" + randomUUID();
    try {
      await writeFile(tmp, JSON.stringify(registro, null, 2) + "\n", { flag: "wx" });
      await rename(tmp, arquivo);
    } finally {
      await rm(tmp, { force: true });
    }
    return resultado;
  });
}

// CLI: cada ação admite apenas as opções que consome.
function numero(valor) {
  exigir(typeof valor === "string" && /^[1-9]\d*$/.test(valor), "ref deve ser inteiro positivo");
  validarRef(Number(valor));
  return Number(valor);
}

async function main(argv) {
  const opcoes = ["dir", "ref", "head-sha", "agent", "branch", "reason",
    "regulacao", "contrato", "regulacao-proxima"];
  const { positionals, values, tokens } = parseArgs({
    args: argv, allowPositionals: true, tokens: true,
    options: {
      ...Object.fromEntries(opcoes.map((campo) => [campo, { type: "string" }])),
      "segurar-proxima": { type: "boolean" },
      despachado: { type: "string", multiple: true },
    },
  });
  const [nome, acao] = positionals;
  const simples = nome === "paths" || nome === "auditar";
  exigir(positionals.length === (simples ? 1 : 2), "comando inválido");
  if (!simples) validarNome(nome);
  const sha = nome === "merges" ? ["head-sha"] : [];
  const permitidas = {
    paths: [], auditar: ["despachado"], list: [], proxima: [],
    enqueue: ["ref", "agent", "branch", ...sha],
    despachar: ["agent", "regulacao"],
    concluir: ["ref", "segurar-proxima", "contrato", "regulacao-proxima", ...sha],
    bloquear: ["ref", "reason"], desbloquear: ["ref"],
  };
  const comando = simples ? nome : acao;
  exigir(Object.hasOwn(permitidas, comando) && (simples || !["paths", "auditar"].includes(comando)),
    "ação desconhecida");
  const aceitas = new Set(["dir", ...permitidas[comando]]);
  for (const token of tokens) {
    if (token.kind !== "option") continue;
    exigir(aceitas.has(token.name), "opção repetida ou inválida: --" + token.name);
    if (token.name !== "despachado") aceitas.delete(token.name);
  }
  const arquivos = caminhos(values.dir);
  if (nome === "paths") return sobLock(arquivos, () => arquivos);
  if (nome === "auditar") {
    const reais = (values.despachado ?? []).map((valor) => {
      const partes = valor.split(":");
      exigir(partes.length === 2, "use --despachado fila:ref");
      return { fila: partes[0], ref: numero(partes[1]) };
    });
    return sobLock(arquivos, filas => auditar(filas, reais));
  }
  if (acao === "list" || acao === "proxima") {
    return sobLock(arquivos, filas => {
      const itens = filas[nome];
      const resumo = resumir(itens);
      return acao === "list" ? { itens, resumo } : { proxima: proxima(itens), resumo };
    });
  }
  const agente = values.agent;
  const headSha = values["head-sha"];
  const ref = acao === "despachar" ? undefined : numero(values.ref);
  // Arquivos JSON da regulação/contrato (#704): despachar exige
  // --regulacao e concluir exige --contrato; sem eles a função barra.
  async function lerJson(caminho, rotulo) {
    if (caminho === undefined) return undefined;
    try {
      return JSON.parse(await readFile(caminho, "utf8"));
    } catch (erro) {
      throw new Error(rotulo + " ilegível: " + erro.message);
    }
  }
  const regulacao = await lerJson(values.regulacao, "--regulacao");
  const contrato = await lerJson(values.contrato, "--contrato");
  const regulacaoProxima = await lerJson(values["regulacao-proxima"], "--regulacao-proxima");
  const operacoes = {
    enqueue: (itens) => enfileirar(nome, itens, { ref, agente, branch: values.branch, headSha }),
    despachar: (itens) => despachar(nome, itens, { agente, regulacao }),
    concluir: (itens) => concluir(nome, itens, {
      ref, headSha, segurarProxima: values["segurar-proxima"], contrato, regulacaoProxima,
    }),
    bloquear: (itens) => bloquear(nome, itens, ref, values.reason),
    desbloquear: (itens) => desbloquear(nome, itens, ref),
  };
  const { itens, ...resultado } = await atualizar(arquivos, nome, operacoes[acao]);
  return { ...resultado, resumo: resumir(itens) };
}

if (process.argv[1] != null && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const resultado = await main(process.argv.slice(2));
    console.log(JSON.stringify(resultado));
    if (resultado.operacionalPercent === 0) process.exitCode = 2;
  } catch (erro) {
    console.error(JSON.stringify({
      ok: false, erro: erro.message,
      ...(erro.ciclo ? { cicloEstado: erro.ciclo.estado, padrao: erro.ciclo.padrao } : {}),
    }));
    process.exitCode = 2;
  }
}
