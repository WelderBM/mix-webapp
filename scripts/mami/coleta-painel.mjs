// Coleta para o painel MAMI (#711). Só a CLI acessa relógio, gh e arquivos.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { avaliarSlaParada, montarPainel, percentualAuditavel, renderizarPainel } from "./painel-saude.mjs";
import { parseComentario } from "./comentario.mjs";

const LABELS = ["precisa-de-voce", "precisa-da-dona"];

function lista(valor, campo) {
  if (!Array.isArray(valor)) throw new TypeError(`${campo}: array obrigatório`);
  return valor;
}

function texto(valor, campo) {
  if (typeof valor !== "string" || !valor.trim()) throw new TypeError(`${campo}: texto obrigatório`);
  return valor;
}

function id(valor) {
  if (!Number.isSafeInteger(valor) || valor <= 0) throw new TypeError("identificador inválido");
  return valor;
}

function shaCompleto(valor) {
  if (typeof valor !== "string" || !/^[a-f\d]{40}$/i.test(valor)) throw new TypeError("SHA inválido");
  return valor.toLowerCase();
}

function instante(valor, campo) {
  // O validador ISO estrito do painel é privado. Um intervalo de duração
  // zero passa pela mesma validação, inclusive para datas fora da janela.
  try {
    avaliarSlaParada({ inicio: valor, agora: valor });
  } catch (erro) {
    throw new TypeError(`${campo}: ${erro.message}`);
  }
  return Date.parse(valor);
}

function limites(agora, janelaHoras) {
  montarPainel({ agora, janelaHoras });
  const fim = Date.parse(agora);
  const inicio = fim - janelaHoras * 3_600_000;
  if (!Number.isFinite(new Date(inicio).getTime())) throw new RangeError("janela fora do calendário");
  return { inicio, fim };
}

export function sanitizarPercentuais(itens) {
  return lista(itens, "percentuais").map((item) => {
    const nome = texto(item.nome, "nome");
    const { rotulo, numerador, denominador, formula } = percentualAuditavel(item);
    if (rotulo === "estimativa") return { nome, estimativa: true };
    return { nome, numerador, denominador, formula };
  });
}

// null indica que outra página ainda pode completar a cadeia.
function cadeiaPrincipal(commits, cabeca, inicio) {
  const porSha = new Map(lista(commits, "commits").map((c) => [shaCompleto(c.sha), c]));
  const cadeia = [];
  let sha = shaCompleto(cabeca);
  while (porSha.has(sha)) {
    const item = porSha.get(sha);
    if (instante(item.commit.committer.date, "committer.date") < inicio) return cadeia;
    cadeia.push(item);
    porSha.delete(sha); // Ciclos também deixam a cadeia incompleta.
    const [pai] = lista(item.parents, "parents");
    if (pai == null) throw new Error("primeiro pai ausente na janela");
    sha = shaCompleto(pai.sha);
  }
  return null;
}

function coletarMerges(prs, commits, { inicio, fim }) {
  const merges = [];
  const reverts = [];
  const avisos = [];
  const shasPr = new Set();

  function procurarRevert(origem, data, titulo, mensagem) {
    const alvoCorpo = mensagem.match(/^Reverts [\w.-]+\/[\w.-]+#(\d+)/m)?.[1];
    const prefixo = mensagem.match(/This reverts commit ([a-f\d]{7,40})\b/i)?.[1];
    if (!/^Revert\s/.test(titulo) && prefixo == null && alvoCorpo == null) return;
    // O (#N) do título original identifica a issue, não o PR.
    const numero = alvoCorpo ?? titulo.match(/^Revert\s+#(\d+)\b/)?.[1];
    reverts.push({ origem, data, prefixo: alvoCorpo == null ? prefixo?.toLowerCase() : undefined, pr: Number(numero) });
  }

  for (const item of lista(prs, "prs")) {
    const pr = id(item.number);
    if (item.merged_at === null) continue;
    const mergedAt = item.merged_at;
    const ms = instante(mergedAt, `PR #${pr} merged_at`);
    const sha = shaCompleto(item.merge_commit_sha);
    shasPr.add(sha);
    if (ms < inicio || ms > fim) continue;
    const fonte = `github-pr#${pr}`;
    merges.push({ mergedAt, revertAt: null, pr, sha, fonte });
    if (item.body != null && typeof item.body !== "string") throw new TypeError(`${fonte}: body inválido`);
    procurarRevert({ fonte, sha }, mergedAt, texto(item.title, "title"), item.body ?? "");
  }

  for (const item of lista(commits, "commits")) {
    const sha = shaCompleto(item.sha);
    const mergedAt = item.commit.committer.date;
    const ms = instante(mergedAt, "committer.date");
    if (ms < inicio || ms > fim || shasPr.has(sha)) continue;
    const fonte = `github-commit:${sha.slice(0, 7)}`;
    if (lista(item.parents, "parents").length > 1) {
      merges.push({ mergedAt, revertAt: null, pr: null, sha, fonte });
    }
    const mensagem = texto(item.commit.message, "message");
    procurarRevert({ fonte, sha }, mergedAt, mensagem.split(/\r?\n/, 1)[0], mensagem);
  }

  // A API entrega os mais recentes primeiro. Só resolvemos depois de
  // conhecer todos os alvos e todas as colisões de prefixo.
  for (const { origem, data, prefixo, pr } of reverts) {
    const candidatos = prefixo == null ? [] : merges.filter((m) => m.sha.startsWith(prefixo));
    const alvo = candidatos.length === 1 ? candidatos[0] : merges.find((m) => m.pr === pr);
    if (!alvo || alvo.sha === origem.sha || Date.parse(data) < Date.parse(alvo.mergedAt)) {
      const motivo = candidatos.length > 1 ? "SHA ambíguo" : "sem alvo válido na janela";
      avisos.push(`${origem.fonte}: revert ${motivo}`);
      continue;
    }
    if (alvo.revertAt == null || Date.parse(data) < Date.parse(alvo.revertAt)) alvo.revertAt = data;
  }
  merges.sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt)
    || (a.pr ?? 0) - (b.pr ?? 0) || a.sha.localeCompare(b.sha));
  return { merges, avisos };
}

function paradasDoItem({ number, timeline, comentarios, closed_at }, janela) {
  const n = id(number);
  const eventos = [];
  function adicionar(data, tipo, chave) {
    const ms = instante(data, `#${n} ${tipo}`);
    if (ms <= janela.fim) eventos.push({ data, ms, tipo, chave });
  }
  if (closed_at !== null) adicionar(closed_at, "closed");
  for (const evento of lista(timeline, "timeline")) {
    const tipo = texto(evento.event, "event");
    if (tipo === "closed") adicionar(evento.created_at, tipo);
    if (tipo === "labeled" || tipo === "unlabeled") {
      const label = texto(evento.label.name, "label.name");
      if (LABELS.includes(label)) adicionar(evento.created_at, tipo, label);
    }
  }
  for (const c of lista(comentarios, "comentarios")) {
    const ms = instante(c.created_at, "comentário");
    if (ms > janela.fim) continue;
    if (typeof c.body !== "string") throw new TypeError("body de comentário inválido");
    const { ok, campos } = parseComentario(c.body);
    if (ok) adicionar(c.created_at, campos.estado === "blocker" ? "blocker" : "retomada", id(c.id));
  }

  // Fechamento no mesmo segundo encerra também as esperas daquele segundo.
  eventos.sort((a, b) => a.ms - b.ms || Number(a.tipo === "closed") - Number(b.tipo === "closed"));
  const abertas = new Map();
  const intervalos = [];
  function fechar(chave, fim) {
    const inicio = abertas.get(chave);
    if (inicio == null) return;
    abertas.delete(chave);
    const fonte = typeof chave === "number"
      ? `github-comentario-blocker#${n}:${chave}` : `github-label:${chave}#${n}`;
    intervalos.push({ inicio, fim, fonte });
  }
  for (const { data, tipo, chave } of eventos) {
    if (tipo === "labeled" || tipo === "blocker") {
      if (!abertas.has(chave)) abertas.set(chave, data);
    } else if (tipo === "unlabeled") {
      fechar(chave, data);
    } else {
      for (const k of abertas.keys()) {
        if (tipo === "closed" || typeof k === "number") fechar(k, data);
      }
    }
  }
  for (const k of abertas.keys()) fechar(k, null);

  // Unir antes de recortar preserva a origem de uma espera contínua.
  const grupos = [];
  for (const p of intervalos.sort(ordenarParadas)) {
    const anterior = grupos.at(-1);
    // Retirar e reaplicar a mesma etiqueta são dois registros distintos.
    const mesmaFonte = anterior && anterior.fontes.size === 1 && anterior.fontes.has(p.fonte);
    if (!anterior || mesmaFonte || (anterior.fim != null && Date.parse(anterior.fim) < Date.parse(p.inicio))) {
      grupos.push({ inicio: p.inicio, fim: p.fim, fontes: new Set([p.fonte]) });
    } else {
      anterior.fontes.add(p.fonte);
      if (p.fim == null || (anterior.fim != null && Date.parse(p.fim) > Date.parse(anterior.fim))) {
        anterior.fim = p.fim;
      }
    }
  }
  return grupos.filter((p) => p.fim == null || Date.parse(p.fim) >= janela.inicio)
    .map(({ inicio, fim, fontes }) => ({ inicio, fim, fonte: [...fontes].join(" + ") }));
}

function ordenarParadas(a, b) {
  return Date.parse(a.inicio) - Date.parse(b.inicio) || a.fonte.localeCompare(b.fonte);
}

export function montarEntrada({ agora, janelaHoras = 48, prs, commits, cabeca, itens, percentuais = [] }) {
  const janela = limites(agora, janelaHoras);
  const cadeia = cadeiaPrincipal(commits, cabeca, janela.inicio);
  if (cadeia == null) throw new Error("cadeia first-parent incompleta na janela");
  const { merges, avisos } = coletarMerges(prs, cadeia, janela);
  const paradas = lista(itens, "itens").flatMap((item) => paradasDoItem(item, janela)).sort(ordenarParadas);
  return { entrada: { merges, paradas, percentuaisExternos: sanitizarPercentuais(percentuais) }, avisos };
}

// --- CLI --------------------------------------------------------------------

function paginar(rota, filtros = {}, desde, campo = "updated_at", parar) {
  const busca = rota === "search/issues";
  const resultado = [];
  for (let page = 1; page <= 100; page++) {
    const query = new URLSearchParams({ ...filtros, per_page: 100, page });
    const resposta = JSON.parse(execFileSync("gh", ["api", `${rota}?${query}`], {
      encoding: "utf8", maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
    }));
    if (busca && (resposta.incomplete_results !== false || !Number.isSafeInteger(resposta.total_count)
      || resposta.total_count < 0 || resposta.total_count > 1000)) {
      throw new Error("busca incompleta ou acima do limite de 1000 resultados");
    }
    const pagina = lista(busca ? resposta.items : resposta, rota);
    for (const item of pagina) {
      if (desde != null && instante(item[campo], campo) < desde) return resultado;
      resultado.push(item);
    }
    if (parar?.(resultado)) return resultado;
    if (busca && resultado.length === resposta.total_count) return resultado;
    if (pagina.length < 100) {
      if (busca) throw new Error("busca truncada");
      return resultado;
    }
  }
  throw new Error(`${rota}: teto de páginas atingido`);
}

function consultarGitHub(repo, base, { inicio, fim }) {
  const raiz = `repos/${repo}`;
  const ordem = { sort: "updated", direction: "desc" };
  const prs = paginar(`${raiz}/pulls`, { state: "closed", base, ...ordem }, inicio);
  // Com until, o primeiro resultado pode pertencer a uma branch lateral.
  const commits = paginar(`${raiz}/commits`, { sha: base }, undefined, undefined, (acumulado) =>
    acumulado.length > 0 && cadeiaPrincipal(acumulado, acumulado[0].sha, inicio) != null);
  if (!commits.length) throw new Error("base sem cabeça");
  const cabeca = commits[0].sha;
  const candidatos = new Map();
  for (const labels of LABELS) {
    for (const state of ["all", "open"]) {
      const encontrados = paginar(`${raiz}/issues`, { labels, state, ...ordem }, state === "all" ? inicio : undefined);
      for (const item of encontrados) candidatos.set(id(item.number), item);
    }
  }
  // A lista por label atual omite esperas que terminaram por remoção.
  for (const evento of paginar(`${raiz}/issues/events`, {}, inicio, "created_at")) {
    if (Date.parse(evento.created_at) > fim) continue;
    const tipo = texto(evento.event, "event");
    if (tipo !== "labeled" && tipo !== "unlabeled") continue;
    if (!LABELS.includes(texto(evento.label?.name, "label.name"))) continue;
    const numero = id(evento.issue?.number);
    if (!candidatos.has(numero)) candidatos.set(numero, { closed_at: evento.issue.closed_at ?? null });
  }
  const busca = paginar("search/issues", { q: `repo:${repo} "estado: blocker" in:comments` });
  const comComentarios = new Set();
  for (const item of busca) {
    comComentarios.add(id(item.number));
    candidatos.set(item.number, item);
  }
  const itens = [];
  for (const [number, { closed_at }] of candidatos) {
    const rota = `${raiz}/issues/${number}`;
    // A timeline também recupera fechamentos anteriores a uma reabertura.
    const timeline = paginar(`${rota}/timeline`);
    const comentarios = comComentarios.has(number) ? paginar(`${rota}/comments`) : [];
    itens.push({ number, closed_at, timeline, comentarios });
  }
  return { prs, commits, cabeca, itens };
}

function executarCli(args) {
  const options = { painel: { type: "boolean" } };
  for (const nome of ["agora", "janela-horas", "repo", "base", "percentuais", "saida"]) {
    options[nome] = { type: "string" };
  }
  const { values, tokens } = parseArgs({ args, options, tokens: true });
  if (tokens.length !== Object.keys(values).length) throw new Error("opção repetida ou inválida");
  const { agora = new Date().toISOString(), repo = "WelderBM/mix-webapp", base = "dev", saida } = values;
  if (!/^[\w-]+\/[\w.-]+$/.test(repo) || /\/\.{1,2}$/.test(repo)) throw new Error("--repo inválido");
  texto(base, "--base");
  if (saida != null) texto(saida, "--saida");
  const janelaHoras = Number(values["janela-horas"] ?? 48);
  const janela = limites(agora, janelaHoras);
  const percentuais = values.percentuais == null ? [] : sanitizarPercentuais(
    JSON.parse(readFileSync(values.percentuais, "utf8")),
  );
  const dados = consultarGitHub(repo, base, janela);
  const { entrada, avisos } = montarEntrada({ ...dados, agora, janelaHoras, percentuais });
  if (avisos.length > 0) {
    for (const aviso of avisos) console.error(aviso);
    throw new Error("Revert não resolvido. Amplie --janela-horas para incluir o merge alvo e confira a referência.");
  }
  const json = JSON.stringify(entrada, null, 2) + "\n";
  const markdown = values.painel ? renderizarPainel(montarPainel({ ...entrada, agora, janelaHoras })) : null;
  if (saida != null) writeFileSync(saida, json);
  if (markdown != null) process.stdout.write(markdown);
  else if (saida == null) process.stdout.write(json);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    executarCli(process.argv.slice(2));
  } catch (erro) {
    console.error(`coleta-painel: ${erro.message}`);
    process.exitCode = 2;
  }
}
