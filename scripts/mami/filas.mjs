/**
 * Motor local de despacho (#690). O orquestrador confere cota (#689)
 * antes de despachar (inclusive ao concluir) e executa a próxima frente.
 * Não inicia agentes, não faz merge, não usa secrets nem workflows.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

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

export function despachar(nome, itens, { ref, agente } = {}, agora = new Date()) {
  validarFila(nome, itens);
  const alvo = proxima(itens);
  exigir(alvo != null, "nenhum item aguardando");
  if (ref !== undefined) exigir(ref === alvo.ref, "despacho fora de ordem");
  const item = { ...alvo, estado: "despachada", despachadoEm: agora.toISOString() };
  if (agente !== undefined) item.agente = texto(agente, "agente");
  return { itens: trocar(nome, itens, alvo, item), proxima: item, bloqueadas: resumir(itens).bloqueadas };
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
  return { itens: trocar(nome, itens, alvo, item), item };
}

export function concluir(nome, itens, { ref, headSha, segurarProxima = false }, agora = new Date()) {
  const alvo = localizar(nome, itens, ref, ["despachada"]);
  if (nome === "merges") {
    exigir(typeof headSha === "string" && headSha.toLowerCase() === alvo.headSha.toLowerCase(),
      "headSha diferente do enfileirado");
  }
  const concluida = { ...alvo, estado: "concluida", concluidoEm: agora.toISOString() };
  const novas = trocar(nome, itens, alvo, concluida);
  // Um único resultado para persistir, sem janela entre liberar e ocupar a vaga.
  if (!segurarProxima && proxima(novas) != null) {
    return { concluida, filaVazia: false, ...despachar(nome, novas, {}, agora) };
  }
  const filaVazia = novas.every(item => item.estado === "concluida");
  return { itens: novas, concluida, filaVazia, proxima: null, bloqueadas: resumir(novas).bloqueadas };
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
  const opcoes = ["dir", "ref", "head-sha", "agent", "branch", "reason"];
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
    despachar: ["agent"], concluir: ["ref", "segurar-proxima", ...sha],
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
  const operacoes = {
    enqueue: (itens) => enfileirar(nome, itens, { ref, agente, branch: values.branch, headSha }),
    despachar: (itens) => despachar(nome, itens, { agente }),
    concluir: (itens) => concluir(nome, itens, { ref, headSha, segurarProxima: values["segurar-proxima"] }),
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
    console.error(JSON.stringify({ ok: false, erro: erro.message }));
    process.exitCode = 2;
  }
}
