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
    if (!arquivos.length && !rotulos.length && !tipo) motivos.push("Classificação sem evidências.");
    for (const arquivo of arquivos) {
      const caminho = arquivo.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
      if (!caminho || /(^|\/)\.\.?(\/|$)|^\/|\/\//.test(caminho)) {
        motivos.push("Caminho inválido.");
      } else if (/^(?:\.github\/workflows\/|scripts\/mami\/|docs\/fluxo\/|(?:AGENTS|CLAUDE)\.md$)/.test(caminho)) {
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

// Reatribuir fornecedores evita que a ordem dos votos decida o resultado
// quando há duplicatas de agente e de fornecedor ao mesmo tempo.
function fornecedoresDistintos(opcoes) {
  const titulares = new Map();
  function atribuir(agente, vistos) {
    for (const fornecedor of opcoes.get(agente)) {
      if (vistos.has(fornecedor)) continue;
      vistos.add(fornecedor);
      if (!titulares.has(fornecedor) || atribuir(titulares.get(fornecedor), vistos)) {
        titulares.set(fornecedor, agente);
        return true;
      }
    }
    return false;
  }
  for (const agente of opcoes.keys()) {
    atribuir(agente, new Set());
    if (titulares.size === TOTAL_VOTANTES) break;
  }
  return [...titulares.keys()];
}

export function avaliarQuorum(entrada) {
  const { nivel, exigeQuorum, implementador, chefe, votos = [], head, janelaInicio, agora } =
    registro(entrada) ? entrada : {};
  const resultado = (estado, motivos, fornecedores = []) => ({
    aprovado: estado === "aprovado" || estado === "dispensado",
    estado, motivos, votosValidos: fornecedores.length, fornecedores,
  });
  const exigido = nivel === undefined ? exigeQuorum :
    nivel === "operacional" ? false : nivel === "regra-arquitetura" ? true : null;
  if (typeof exigido !== "boolean" || (exigeQuorum !== undefined && exigeQuorum !== exigido)) {
    return resultado("bloqueado", ["Criticidade ausente, inválida ou contraditória."]);
  }
  if (!exigido) return resultado("dispensado", []);

  const inicio = instante(janelaInicio);
  const atual = instante(agora);
  const fim = inicio + JANELA_QUORUM_MS;
  const commit = sha(head);
  const erros = [];
  if (!commit) erros.push("Head inválido.");
  if (!identificado(implementador)) erros.push("Implementador ou fornecedor inválido.");
  if (!Number.isFinite(inicio) || !Number.isFinite(atual) || atual < inicio) erros.push("Janela inválida.");
  if (!Array.isArray(votos)) erros.push("Lista de votos inválida.");
  if (erros.length) return resultado("bloqueado", erros);

  const autor = normalizar(implementador.agente);
  const pendencias = [];
  if (chefe == null) pendencias.push("Falta veredito do chefe.");
  else if (!identificado(chefe)) erros.push("Chefe ou fornecedor inválido.");
  else {
    const agente = normalizar(chefe.agente);
    if (agente === autor || agente === "russell") erros.push("Chefe impedido.");
    if (normalizar(chefe.fornecedor) === normalizar(implementador.fornecedor)) {
      erros.push("Chefe deve ser de outro fornecedor.");
    }
    if (sha(chefe.head) !== commit) erros.push("Chefe avaliou outro head ou head inválido.");
    if (chefe.bloqueantes !== 0 || chefe.importantes !== 0) {
      erros.push("Chefe deve confirmar zero bloqueantes e zero importantes.");
    }
  }

  const opcoes = new Map();
  for (const voto of votos) {
    if (!identificado(voto) || sha(voto.head) !== commit) continue;
    const agente = normalizar(voto.agente);
    const em = instante(voto.em);
    if (agente === autor || !(em >= inicio && em <= fim && em <= atual)) continue;
    if (voto.veredito === "bloqueia") {
      erros.push(`Voto de bloqueio de ${agente}.`);
    } else if (voto.veredito === "aprova") {
      if (!opcoes.has(agente)) opcoes.set(agente, new Set());
      opcoes.get(agente).add(normalizar(voto.fornecedor));
    }
  }
  const fornecedores = fornecedoresDistintos(opcoes);
  if (fornecedores.length < VOTOS_QUORUM) pendencias.push("Faltam votos de agentes e fornecedores distintos.");
  if (atual > fim && (pendencias.length || erros.length)) {
    erros.push("Janela expirada sem aprovação. É necessário abrir nova janela.");
  }
  const estado = erros.length ? "bloqueado" : pendencias.length ? "pendente" : "aprovado";
  return resultado(estado, [...erros, ...pendencias], fornecedores);
}

export function avaliarMerge(entrada) {
  const { pr, ci, bloqueantes, importantes, quorum, mergeEmAndamento } = registro(entrada) ? entrada : {};
  const erros = [];
  const pendencias = [];
  const prValido = numero => Number.isSafeInteger(numero) && numero > 0;
  if (!prValido(pr)) erros.push("PR inválido.");
  if (mergeEmAndamento !== null && !prValido(mergeEmAndamento)) erros.push("Estado da fila inválido.");
  else if (mergeEmAndamento !== null && mergeEmAndamento !== pr) {
    pendencias.push("Aguardar o merge atual. Um PR atômico por vez em dev.");
  }
  if (ci === "failure" || ci === "vermelho") erros.push("CI vermelho.");
  else if (ci !== "success" && ci !== "verde") pendencias.push("Aguardar CI verde.");
  if (bloqueantes !== 0) erros.push("Exigidos zero bloqueantes.");
  if (importantes !== 0) erros.push("Exigidos zero importantes.");
  if (!registro(quorum) || quorum.aprovado !== true ||
      (quorum.estado !== undefined && !["dispensado", "aprovado"].includes(quorum.estado))) {
    const destino = quorum?.estado === "pendente" && quorum.aprovado === false ? pendencias : erros;
    destino.push("Quórum não aprovado.");
    if (listaTextos(quorum?.motivos)) destino.push(...quorum.motivos);
  }
  const estado = erros.length ? "bloqueado" : pendencias.length ? "pendente" : "liberado";
  return { liberado: estado === "liberado", estado, motivos: [...erros, ...pendencias] };
}
