import { pathToFileURL } from "node:url";

const label = "desatualizado-dev";
const SHA_RE = /^[a-f0-9]{40}$/;

class ErroHttp extends Error {
  constructor(method, path, status, corpo) {
    super(`${method} ${path}: HTTP ${status}`);
    this.status = status;
    this.corpo = corpo;
  }
}

class ErroDevMudou extends Error {}

function encontrarLabel(labels) {
  if (!Array.isArray(labels)) return null;
  const alvo = label.toLowerCase();
  return (
    labels.find(
      (item) => item != null && typeof item.name === "string" && item.name.toLowerCase() === alvo,
    ) ?? null
  );
}

function ehLabelExistente(erro) {
  return (
    erro instanceof ErroHttp &&
    erro.status === 422 &&
    Array.isArray(erro.corpo?.errors) &&
    erro.corpo.errors.some((item) => item?.code === "already_exists")
  );
}

export function decidir(atraso, marcada) {
  if (!Number.isSafeInteger(atraso) || atraso < 0) throw new Error("behind_by inválido");
  if (atraso > 0) return "marcar";
  return marcada ? "remover" : "nada";
}

export const marcador = (sha) => `<!-- integracao-dev:${sha} -->`;
export const jaComentado = (comentarios, sha) =>
  Array.isArray(comentarios) &&
  comentarios.some(
    (item) =>
      item != null &&
      item.user?.login === "github-actions[bot]" &&
      item.user?.type === "Bot" &&
      typeof item.body === "string" &&
      item.body.includes(marcador(sha)),
  );

export function comentario(sha, n) {
  return [
    marcador(sha),
    `dev avançou para \`${sha.slice(0, 12)}\`. Este PR está ${n} ${n === 1 ? "commit" : "commits"} atrás.`,
    "O CI e o veredito anteriores perderam a validade para merge. Integre a ponta atual, repita o CI e solicite nova revisão no novo head (#699/#702).",
  ].join("\n");
}

export async function executar(env = process.env, enviar = fetch, log = console.log) {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, GITHUB_SHA: dev } = env;
  if (!token || !repo || typeof dev !== "string" || !SHA_RE.test(dev)) {
    throw new Error("Ambiente GitHub inválido");
  }

  async function api(path, method = "GET", dados) {
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "mix-webapp-integracao-dev",
    };
    const opcoes = { method, headers };
    if (dados !== undefined && method !== "GET" && method !== "DELETE") {
      headers["Content-Type"] = "application/json";
      opcoes.body = JSON.stringify(dados);
    }
    const resposta = await enviar(`https://api.github.com/repos/${repo}/${path}`, opcoes);
    if (!resposta.ok) {
      let corpo = null;
      try {
        corpo = await resposta.json();
      } catch {
        corpo = null;
      }
      throw new ErroHttp(method, path, resposta.status, corpo);
    }
    return resposta.status === 204 ? null : resposta.json();
  }

  async function listar(path) {
    const itens = [];
    const sep = path.includes("?") ? "&" : "?";
    for (let page = 1; ; page++) {
      const lote = await api(`${path}${sep}per_page=100&page=${page}`);
      if (!Array.isArray(lote)) throw new Error(`Lista inválida: ${path}`);
      itens.push(...lote);
      if (lote.length < 100) return itens;
    }
  }

  let pronta = false;
  let labelRepo = label;
  const resumo = { marcar: 0, remover: 0, nada: 0, comentarios: 0 };
  const falhas = [];
  // Inclui drafts. Captura a lista antes de alterar qualquer PR.
  const prs = await listar("pulls?state=open&base=dev");
  for (const pr of prs) {
    const number = pr?.number;
    const headSha = pr?.head?.sha;
    const labels = pr?.labels;
    try {
      if (!Number.isSafeInteger(number) || number <= 0) {
        throw new Error(`PR com número inválido: ${String(number)}`);
      }
      if (typeof headSha !== "string" || !SHA_RE.test(headSha)) {
        throw new Error(`#${number}: head.sha inválido (${String(headSha)})`);
      }
      const path = `issues/${number}`;
      const comparacao = await api(`compare/dev...${headSha}`);
      const baseSha = comparacao?.base_commit?.sha;
      if (typeof baseSha !== "string" || !SHA_RE.test(baseSha)) {
        throw new Error(`#${number}: base_commit.sha inválido (${String(baseSha)})`);
      }
      if (baseSha !== dev) {
        throw new ErroDevMudou(`#${number}: dev mudou desde ${dev}. Execute novamente na ponta atual.`);
      }
      const n = comparacao?.behind_by;
      const labelEncontrada = encontrarLabel(labels);
      const marcada = labelEncontrada !== null;
      const acao = decidir(n, marcada);
      let comentou = false;
      if (acao === "remover") {
        try {
          await api(`${path}/labels/${encodeURIComponent(labelEncontrada.name)}`, "DELETE");
        } catch (erro) {
          if (!(erro instanceof ErroHttp && erro.status === 404)) throw erro;
        }
      } else if (acao === "marcar") {
        if (!marcada) {
          if (!pronta) {
            const existente = encontrarLabel(await listar("labels"));
            if (existente) {
              labelRepo = existente.name;
            } else {
              try {
                await api("labels", "POST", {
                  name: label,
                  color: "c5ced6",
                  description: "Integre dev, repita o CI e peça nova revisão antes do merge.",
                });
              } catch (erro) {
                if (!ehLabelExistente(erro)) throw erro;
              }
            }
            pronta = true;
          }
          await api(`${path}/labels`, "POST", { labels: [labelRepo] });
        }
        const comentarios = `${path}/comments`;
        if (headSha !== dev && !jaComentado(await listar(comentarios), dev)) {
          await api(comentarios, "POST", { body: comentario(dev, n) });
          comentou = true;
          resumo.comentarios++;
        }
      }
      resumo[acao]++;
      log(`#${number} head=${headSha} behind_by=${n} ação=${acao} comentou=${comentou}`);
    } catch (erro) {
      if (erro instanceof ErroDevMudou) throw erro;
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      const mensagem = detalhe.startsWith(`#${number}:`) ? detalhe : `#${number}: ${detalhe}`;
      falhas.push(mensagem);
      log(`#${number} erro=${detalhe}`);
    }
  }
  log(`dev=${dev} resumo=${JSON.stringify(resumo)} falhas=${falhas.length}`);
  if (falhas.length > 0) {
    throw new Error(`Falhas ao processar ${falhas.length} PR(s): ${falhas.join("; ")}`);
  }
  return resumo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await executar();
}
