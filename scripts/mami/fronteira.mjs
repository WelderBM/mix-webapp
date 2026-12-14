// #692 — proposta da turma. A palavra final é de Welder.
import { LISTA_PARADA, avaliarAutorizacao } from "./parada.mjs";

export const VERSAO_FRONTEIRA = 1;
export const STATUS_FRONTEIRA = "proposta";

function categoria(id, descricao, classe, itemParada = null) {
  return Object.freeze({ id, descricao, classe, itemParada });
}

export const CATEGORIAS = Object.freeze([
  categoria("triagem", "Criar ou editar issues e fazer triagem de etiquetas", "autonomo"),
  categoria("implementar", "Implementar código, documentação e testes em branch nova de dev", "autonomo"),
  categoria("revisar", "Abrir PR em rascunho e comentar revisões", "autonomo"),
  categoria("corrigir", "Corrigir falhas de CI e achados de revisão", "autonomo"),
  categoria("merge-dev", "Fazer merge em dev com CI verde e zero bloqueantes do chefe no head exato", "autonomo"),
  categoria("encerrar", "Fechar issue com aceite comprovado e liberar reserva", "autonomo"),
  categoria("despachar", "Escolher implementador e chefe, despachar e redespachar dentro do travessão", "autonomo"),
  categoria("regressao", "Reverter ou corrigir regressão em dev", "autonomo"),
  categoria("registrar", "Documentar decisão já tomada sem criar decisão nova", "autonomo"),
  categoria("preparar", "Preparar arte, texto ou pacote sem publicar", "autonomo"),
  categoria("observar", "Consultar logs, métricas e staging sem dados pessoais de clientes", "autonomo"),
  categoria("dependencia", "Atualizar dependência em dev com CI e revisão", "autonomo"),
  categoria("propor", "Propor mudanças na fronteira, lista de parada ou política do travessão", "autonomo"),

  categoria("producao", "Atuar em produção ou master, inclusive promover dev", "so-welder", "producao"),
  categoria("arquivo-restrito", "Alterar arquivo restrito ou workflow", "so-welder", "arquivo-restrito"),
  categoria("secret-permissao", "Alterar secret, permissão ou credencial, ou conectar conta", "so-welder", "secret-permissao"),
  categoria("custo", "Autorizar gasto, plano, compra, conta paga ou orçamento de Ads", "so-welder", "custo"),
  categoria("publicar", "Publicar ou enviar mensagem externa em nome da loja ou a cliente", "so-welder"),
  categoria("dados-cliente", "Acessar, exportar ou compartilhar dados pessoais de clientes além da rotina", "so-welder"),
  categoria("destrutiva", "Executar ação irreversível fora de dev, apagar dados, repositório ou branch protegida ou fazer migração destrutiva", "so-welder"),
  categoria("governanca", "Aprovar mudança da fronteira, lista de parada ou política do travessão", "so-welder"),
  categoria("juridico", "Aceitar termos, criar conta pela loja ou por Welder ou tratar de contrato, jurídico, CNPJ ou banco", "so-welder"),
  categoria("produto", "Decidir sobre produto com custo ou risco comercial relevante sem outra regra específica", "so-welder"),

  categoria("politica-loja", "Definir preço à vista, promoção, sortimento e operação física da loja", "so-dona", "politica-loja"),
]);

const texto = (v) => typeof v === "string" && v.trim() !== "";
const idValido = (v) => texto(v) && v === v.trim() && !/[\r\n]/.test(v);
const objeto = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const buscar = (id) => CATEGORIAS.find((c) => c.id === id);

export function classificarCategoria(id) {
  const regra = buscar(id);
  if (regra) return { classe: regra.classe, conhecida: true, motivo: null };
  return { classe: "so-welder", conhecida: false, motivo: "Categoria não classificada. Parar até entrar na lista." };
}

export function validarFronteira(categorias = CATEGORIAS) {
  if (!Array.isArray(categorias)) return { ok: false, erros: ["lista inválida"] };
  const erros = [];
  const ids = new Set();
  const cobertura = new Map(LISTA_PARADA.map(({ id }) => [id, 0]));
  for (const c of categorias) {
    if (!objeto(c) || !idValido(c.id) || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(c.id)) {
      erros.push("id inválido");
      continue;
    }
    if (ids.has(c.id)) erros.push(c.id + " duplicado");
    ids.add(c.id);
    if (!texto(c.descricao)) erros.push(c.id + " sem descrição");
    if (!["autonomo", "so-welder", "so-dona"].includes(c.classe)) erros.push(c.id + " com classe inválida");
    if (c.itemParada === null) continue;
    const item = LISTA_PARADA.find((i) => i.id === c.itemParada);
    if (!item) {
      erros.push(c.id + " com item de parada inexistente");
      continue;
    }
    cobertura.set(item.id, cobertura.get(item.id) + 1);
    if (c.classe !== "so-" + item.quemAutoriza.toLowerCase()) erros.push(c.id + " com autorizador incoerente");
  }
  for (const [id, n] of cobertura) {
    if (n !== 1) erros.push(id + " exige cobertura única, recebeu " + n);
  }
  return { ok: erros.length === 0, erros };
}

function instante(v) {
  if (!texto(v) || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(v)) return NaN;
  const ms = Date.parse(v);
  const dia = v.slice(0, 10);
  return Number.isFinite(ms) && new Date(dia).toISOString().startsWith(dia) ? ms : NaN;
}

function indexar(lista, erros, rejeitarAmbiguos = false) {
  const mapa = new Map();
  const repetidos = new Set();
  if (!Array.isArray(lista)) {
    erros.push({ id: null, motivo: "lista inválida" });
    return mapa;
  }
  for (const entrada of lista) {
    if (!objeto(entrada) || !idValido(entrada.id)) {
      erros.push({ id: null, motivo: "id inválido" });
    } else if (mapa.has(entrada.id)) {
      erros.push({ id: entrada.id, motivo: "id duplicado" });
      repetidos.add(entrada.id);
    } else {
      mapa.set(entrada.id, entrada);
    }
  }
  if (rejeitarAmbiguos) for (const id of repetidos) mapa.delete(id);
  return mapa;
}

export function montarPacoteAssincrono(pendencias, contexto = {}) {
  const erros = [];
  const grupos = { welder: [], dona: [] };
  const pacote = { versao: VERSAO_FRONTEIRA, total: 0, grupos, erros };
  if (contexto?.geradoEm !== undefined) {
    if (Number.isFinite(instante(contexto.geradoEm))) pacote.geradoEm = contexto.geradoEm;
    else erros.push({ id: null, motivo: "geradoEm inválido" });
  }
  for (const [id, p] of indexar(pendencias, erros)) {
    const { categoria, pergunta, recomendacao, impactoSeEsperar, prazo, head } = p;
    if (!idValido(categoria) || ![pergunta, recomendacao, impactoSeEsperar].every(texto) ||
        (prazo !== undefined && !Number.isFinite(instante(prazo))) ||
        (head !== undefined && !(texto(head) && /^[a-f0-9]{40}$/i.test(head)))) {
      erros.push({ id, motivo: "pendência inválida" });
      continue;
    }
    const { classe, conhecida } = classificarCategoria(categoria);
    if (classe === "autonomo") {
      erros.push({ id, motivo: "pendência autônoma, a turma resolve" });
      continue;
    }
    const grupo = classe === "so-dona" ? grupos.dona : grupos.welder;
    grupo.push({ id, categoria, pergunta, recomendacao, impactoSeEsperar, prazo, head, conhecida });
    pacote.total++;
  }
  const limite = (p) => p.prazo == null ? Infinity : instante(p.prazo);
  for (const grupo of Object.values(grupos)) {
    grupo.sort((a, b) => limite(a) - limite(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return pacote;
}

export function formatarPacote(pacote) {
  if (!pacote?.grupos || !Array.isArray(pacote.grupos.welder) || !Array.isArray(pacote.grupos.dona)) return "Pacote inválido";
  const linhas = [];
  for (const [i, grupo] of [pacote.grupos.welder, pacote.grupos.dona].entries()) {
    if (!grupo.length) continue;
    linhas.push("### " + (i + 1) + (i === 0 ? " Welder" : " Dona"));
    for (const [j, p] of grupo.entries()) {
      const marca = p.conhecida ? "" : " — categoria não classificada";
      linhas.push("**" + (i + 1) + "." + (j + 1) + "** [" + p.id + "] " + p.pergunta + marca,
        "- Recomendação — " + p.recomendacao, "- Impacto de esperar — " + p.impactoSeEsperar);
      if (p.prazo != null) linhas.push("- Prazo — " + p.prazo);
      if (p.head != null) linhas.push("- Head — " + p.head);
    }
  }
  return linhas.join("\n") || "sem pendências";
}

// #692 — fora da lista #674, proposta de autorização por categoria com prazo obrigatório.
function impedimento(t, contexto) {
  const regra = t.categoria === undefined
    ? CATEGORIAS.find((c) => c.itemParada != null && c.itemParada === t.itemParada)
    : buscar(t.categoria);
  if (!regra) return classificarCategoria(undefined).motivo;
  if (t.itemParada != null && t.itemParada !== regra.itemParada) return "categoria e item de parada incompatíveis";
  if (regra.classe === "autonomo") return null;
  if (!objeto(contexto) || contexto.agora == null) return "agora ausente";
  const a = t.autorizacao;
  if (regra.itemParada != null) return avaliarAutorizacao(regra.itemParada, a, contexto).motivo;

  const agora = contexto.agora instanceof Date ? contexto.agora.getTime() : instante(contexto.agora);
  if (!objeto(a) || a.tipo !== "explicita" || !texto(a.quem) ||
      "so-" + a.quem.trim().toLowerCase() !== regra.classe || a.escopo !== regra.id ||
      !(instante(a.quando) <= agora && agora < instante(a.expiraEm))) {
    return "autorização ausente, inválida ou expirada";
  }
  if ("head" in a && !(texto(a.head) && /^[a-f0-9]{40}$/i.test(a.head) &&
      texto(contexto.head) && a.head.toLowerCase() === contexto.head.toLowerCase())) return "head inválido ou diferente";
  return null;
}

export function fallbackAprovacaoExpirada(tarefas, contexto) {
  const erros = [];
  const mapa = indexar(tarefas, erros, true);
  const executar = [];
  const pacote = [];
  const bloqueios = new Map();
  const restantes = new Map();
  const dependentes = new Map();
  const prontas = [];

  for (const [id, t] of mapa) {
    const motivo = impedimento(t, contexto);
    if (motivo != null) {
      bloqueios.set(id, motivo);
      pacote.push(id);
    }
    const { dependeDe = [] } = t;
    if (!Array.isArray(dependeDe) || Array.from(dependeDe).some((d) => !mapa.has(d))) {
      erros.push({ id, motivo: "dependência inválida ou ausente" });
      if (!motivo) bloqueios.set(id, "dependência inválida ou ausente");
      prontas.push(id);
      continue;
    }
    restantes.set(id, dependeDe.length);
    if (!dependeDe.length) prontas.push(id);
    for (const d of dependeDe) {
      if (!dependentes.has(d)) dependentes.set(d, []);
      dependentes.get(d).push(id);
    }
  }

  // Ordem topológica iterativa. Propaga também o bloqueio de cada frente concluída na análise.
  for (const id of prontas) {
    restantes.delete(id);
    if (!bloqueios.has(id)) executar.push(id);
    for (const d of dependentes.get(id) ?? []) {
      if (bloqueios.has(id) && !bloqueios.has(d)) bloqueios.set(d, "dependência estacionada: " + id);
      restantes.set(d, restantes.get(d) - 1);
      if (restantes.get(d) === 0) prontas.push(d);
    }
  }
  for (const id of restantes.keys()) {
    if (!bloqueios.has(id)) bloqueios.set(id, "ciclo de dependências ou dependência de ciclo");
  }
  const estacionar = [];
  for (const id of mapa.keys()) {
    if (bloqueios.has(id)) estacionar.push({ id, motivo: bloqueios.get(id), estado: "estacionada-aguardando-pacote" });
  }
  return { executar, estacionar, pacote, erros };
}
