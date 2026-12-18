// #693: separar a decisão da automação evita que silêncio, dados incompletos
// ou evidências de outro commit autorizem uma mudança de regra.
export const JANELA_QUORUM_MS = 600_000;
export const VOTOS_QUORUM = 2;
export const TOTAL_VOTANTES = 3;

const normalizar = valor => typeof valor === "string"
  ? valor.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  : "";
const registro = valor => valor !== null && typeof valor === "object" && !Array.isArray(valor);
const listaTextos = lista => Array.isArray(lista) && [...lista].every(item => normalizar(item));
const criticos = new Set(["regra", "arquitetura", "regra-arquitetura"]);

export function classificarCriticidade(entrada) {
  const { arquivos, rotulos = [], tipo } = registro(entrada) ? entrada : {};
  const motivos = [];
  if (!listaTextos(arquivos) || !listaTextos(rotulos) ||
      (tipo !== undefined && !normalizar(tipo))) {
    motivos.push("Dados de classificação inválidos.");
  } else {
    if (!arquivos.length) motivos.push("Classificação sem evidências.");
    for (const arquivo of arquivos) {
      const caminho = arquivo.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
      if (!caminho || caminho.endsWith("/") || /(^|\/)\.\.?(\/|$)|^\/|\/\//.test(caminho)) {
        motivos.push("Caminho inválido.");
      } else if (/^(?:(?:\.github\/workflows|scripts\/mami|docs\/fluxo)(?:\/|$)|(?:AGENTS|CLAUDE)\.md$)/i.test(caminho)) {
        motivos.push(`Arquivo crítico: ${caminho}.`);
      }
    }
    if (rotulos.some(r => criticos.has(normalizar(r)))) motivos.push("Rótulo crítico.");
    if (criticos.has(normalizar(tipo))) motivos.push("Tipo crítico.");
  }
  const exigeQuorum = motivos.length > 0;
  return { nivel: exigeQuorum ? "regra-arquitetura" : "operacional", exigeQuorum, motivos };
}

// Date.parse aceita estouros de calendário e depende do fuso local sem offset.
function instante(valor) {
  if (valor instanceof Date) return valor.getTime();
  if (Number.isInteger(valor)) return new Date(valor).getTime();
  if (typeof valor !== "string") return NaN;
  const partes = /^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d))?$/.exec(valor);
  if (!partes) return NaN;
  const dia = new Date(partes[1]);
  if (!Number.isFinite(dia.getTime()) || !dia.toISOString().startsWith(partes[1])) return NaN;
  return Date.parse(valor);
}

const sha = valor => typeof valor === "string" && /^[a-f0-9]{40}$/i.test(valor)
  ? valor.toLowerCase() : "";
const identificado = pessoa => registro(pessoa) && normalizar(pessoa.agente) && normalizar(pessoa.fornecedor);

export function avaliarQuorum(entrada) {
  const { nivel, exigeQuorum, implementador, chefe, votos = [], head, janelaInicio, agora } =
    registro(entrada) ? entrada : {};
  const commit = sha(head);
  const resultado = (estado, motivos, fornecedores = []) => ({
    aprovado: estado === "aprovado" || estado === "dispensado",
    head: commit || null, estado, motivos, votosValidos: fornecedores.length, fornecedores,
  });
  const exigido = nivel === undefined ? exigeQuorum :
    nivel === "operacional" ? false : nivel === "regra-arquitetura" ? true : null;
  if (typeof exigido !== "boolean" || (exigeQuorum !== undefined && exigeQuorum !== exigido)) {
    return resultado("bloqueado", ["Criticidade ausente, inválida ou contraditória."]);
  }
  if (!exigido) {
    if (head != null && !commit) return resultado("bloqueado", ["Head inválido."]);
    return resultado("dispensado", []);
  }

  const inicio = instante(janelaInicio);
  const atual = instante(agora);
  const fim = inicio + JANELA_QUORUM_MS;
  const erros = [];
  if (!commit) erros.push("Head inválido.");
  if (!identificado(implementador)) erros.push("Implementador ou fornecedor inválido.");
  if (!Number.isFinite(inicio) || !Number.isFinite(atual) || atual < inicio) erros.push("Janela inválida.");
  if (!Array.isArray(votos)) erros.push("Lista de votos inválida.");
  if (erros.length) return resultado("bloqueado", erros);

  const autor = normalizar(implementador.agente);
  const origem = normalizar(implementador.fornecedor);
  const identidades = new Map([[autor, origem]]);
  const naJanela = em => em >= inicio && em <= fim && em <= atual;
  const pendencias = [];
  if (chefe == null) pendencias.push("Falta veredito do chefe.");
  else if (!identificado(chefe)) erros.push("Chefe ou fornecedor inválido.");
  else {
    const agente = normalizar(chefe.agente);
    if (agente === autor || /(?:^|[^a-z])russell(?:$|[^a-z])/.test(agente)) erros.push("Chefe impedido.");
    const fornecedor = normalizar(chefe.fornecedor);
    if (identidades.has(agente) && identidades.get(agente) !== fornecedor) {
      erros.push("Fornecedor divergente para " + agente + ".");
    } else {
      identidades.set(agente, fornecedor);
    }
    if (!naJanela(instante(chefe.em))) erros.push("Instante do chefe inválido ou fora da janela.");
    if ("veredito" in chefe && normalizar(chefe.veredito) !== "aprova") {
      erros.push("Chefe não aprovou.");
    }
    if (fornecedor === origem) {
      erros.push("Chefe deve ser de outro fornecedor.");
    }
    if (sha(chefe.head) !== commit) erros.push("Chefe avaliou outro head ou head inválido.");
    if (chefe.bloqueantes !== 0 || chefe.importantes !== 0) {
      erros.push("Chefe deve confirmar zero bloqueantes e zero importantes.");
    }
  }

  const aprovacoes = new Set();
  for (const voto of votos) {
    if (!identificado(voto) || sha(voto.head) !== commit) continue;
    const agente = normalizar(voto.agente);
    const fornecedor = normalizar(voto.fornecedor);
    if (identidades.has(agente) && identidades.get(agente) !== fornecedor) {
      erros.push("Fornecedor divergente para " + agente + ".");
      continue;
    }
    identidades.set(agente, fornecedor);
    if (!naJanela(instante(voto.em))) continue;
    const veredito = normalizar(voto.veredito);
    if (veredito === "bloqueia") {
      erros.push("Voto de bloqueio de " + agente + ".");
    } else if (veredito !== "aprova") {
      erros.push("Veredito inválido de " + agente + ".");
    } else if (agente !== autor && fornecedor !== origem) {
      aprovacoes.add(fornecedor);
    }
  }
  const fornecedores = [...aprovacoes].slice(0, TOTAL_VOTANTES);
  if (fornecedores.length < VOTOS_QUORUM) pendencias.push("Faltam votos de agentes e fornecedores distintos.");
  if (atual > fim && (pendencias.length || erros.length)) {
    erros.push("Janela expirada sem aprovação. É necessário abrir nova janela.");
  }
  const estado = erros.length ? "bloqueado" : pendencias.length ? "pendente" : "aprovado";
  return resultado(estado, [...erros, ...pendencias], fornecedores);
}

function quorumValido(quorum, head) {
  if (!registro(quorum) || quorum.aprovado !== true ||
      !Array.isArray(quorum.motivos) || quorum.motivos.length !== 0) return false;
  const commit = sha(head);
  if (head != null && !commit) return false;
  const quorumCommit = sha(quorum.head);
  if (quorum.head != null && !quorumCommit) return false;
  if (quorum.estado === "dispensado") {
    return !commit || !quorumCommit || commit === quorumCommit;
  }
  const { votosValidos, fornecedores } = quorum;
  return quorum.estado === "aprovado" && !!commit && commit === quorum.head &&
    Number.isInteger(votosValidos) && votosValidos >= VOTOS_QUORUM && votosValidos <= TOTAL_VOTANTES &&
    listaTextos(fornecedores) && fornecedores.length === votosValidos &&
    new Set(fornecedores.map(normalizar)).size === votosValidos;
}

export function avaliarMerge(entrada) {
  const { pr, head, ci, bloqueantes, importantes, quorum, mergeEmAndamento } = registro(entrada) ? entrada : {};
  const erros = [];
  const pendencias = [];
  const prValido = numero => Number.isSafeInteger(numero) && numero > 0;
  if (!prValido(pr)) erros.push("PR inválido.");
  if (mergeEmAndamento !== null && !prValido(mergeEmAndamento)) erros.push("Estado da fila inválido.");
  else if (mergeEmAndamento !== null && mergeEmAndamento !== pr) {
    pendencias.push("Aguardar o merge atual. Um PR atômico por vez em dev.");
  }
  const status = normalizar(ci);
  if (["pending", "pendente", "in_progress", "queued", "amarelo"].includes(status)) {
    pendencias.push("Aguardar CI verde.");
  } else if (!["success", "verde"].includes(status)) {
    erros.push("CI falhou ou está inválido.");
  }
  if (bloqueantes !== 0) erros.push("Exigidos zero bloqueantes.");
  if (importantes !== 0) erros.push("Exigidos zero importantes.");
  if (head != null && !sha(head)) erros.push("Head inválido.");
  if (registro(quorum) && quorum.head != null && !sha(quorum.head)) {
    erros.push("Head do quórum inválido.");
  }
  if (!quorumValido(quorum, head)) {
    const destino = quorum?.estado === "pendente" && quorum.aprovado === false ? pendencias : erros;
    destino.push("Quórum não aprovado.");
    if (listaTextos(quorum?.motivos)) destino.push(...quorum.motivos);
  }
  const estado = erros.length ? "bloqueado" : pendencias.length ? "pendente" : "liberado";
  return { liberado: estado === "liberado", estado, motivos: [...erros, ...pendencias] };
}
