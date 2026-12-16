const label = "desatualizado-dev";

export function decidir(atraso, marcada) {
  if (!Number.isSafeInteger(atraso) || atraso < 0) throw new Error("behind_by inválido");
  if (atraso > 0) return "marcar";
  return marcada ? "remover" : "nada";
}

export const marcador = (sha) => `<!-- integracao-dev:${sha} -->`;
export const jaComentado = (comentarios, sha) =>
  comentarios.some(({ body }) => body.includes(marcador(sha)));

export function comentario(sha, n) {
  return [
    marcador(sha),
    `dev avançou para \`${sha.slice(0, 12)}\`. Este PR está ${n} ${n === 1 ? "commit" : "commits"} atrás.`,
    "O CI e o veredito anteriores perderam a validade para merge. Integre a ponta atual, repita o CI e solicite nova revisão no novo head (#699/#702).",
  ].join("\n");
}

export async function executar(env = process.env, enviar = fetch, log = console.log) {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, GITHUB_SHA: dev } = env;
  if (!token || !repo || !/^[a-f0-9]{40}$/.test(dev)) throw new Error("Ambiente GitHub inválido");

  async function api(path, method = "GET", dados) {
    const resposta = await enviar(`https://api.github.com/repos/${repo}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(dados),
    });
    if (!resposta.ok) throw new Error(`${method} ${path}: HTTP ${resposta.status}`);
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

  const temLabel = (labels) => labels.some(({ name }) => name === label);
  let pronta = false;
  const resumo = { marcar: 0, remover: 0, nada: 0, comentarios: 0 };
  // Inclui drafts. Captura a lista antes de alterar qualquer PR.
  const prs = await listar("pulls?state=open&base=dev");
  for (const { number, head, labels } of prs) {
    const path = `issues/${number}`;
    const comparacao = await api(`compare/dev...${head.sha}`);
    if (comparacao.base_commit.sha !== dev) {
      throw new Error(`#${number}: dev mudou desde ${dev}. Execute novamente na ponta atual.`);
    }
    const n = comparacao.behind_by;
    const marcada = temLabel(labels);
    const acao = decidir(n, marcada);
    let comentou = false;
    if (acao === "remover") {
      await api(`${path}/labels/${label}`, "DELETE");
    } else if (acao === "marcar") {
      if (!marcada) {
        if (!pronta && !temLabel(await listar("labels"))) {
          await api("labels", "POST", {
            name: label, color: "c5ced6",
            description: "Integre dev, repita o CI e peça nova revisão antes do merge.",
          });
        }
        pronta = true;
        await api(`${path}/labels`, "POST", { labels: [label] });
      }
      const comentarios = `${path}/comments`;
      if (head.sha !== dev && !jaComentado(await listar(comentarios), dev)) {
        await api(comentarios, "POST", { body: comentario(dev, n) });
        comentou = true;
        resumo.comentarios++;
      }
    }
    resumo[acao]++;
    log(`#${number} head=${head.sha} behind_by=${n} ação=${acao} comentou=${comentou}`);
  }
  log(`dev=${dev} resumo=${JSON.stringify(resumo)}`);
  return resumo;
}

if (import.meta.main) await executar();
