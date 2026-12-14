// #674: a fila decide se pode despachar. O gate continua responsável
// pelas verificações da frente. Manter a versão em sincronia com o §21.
export const VERSAO_LISTA_PARADA = 1;
export const LISTA_PARADA = Object.freeze([
  Object.freeze({
    id: "producao",
    descricao: "Promoção de dev para master ou produção",
    quemAutoriza: "Welder",
    exigeHead: true,
  }),
  Object.freeze({
    id: "arquivo-restrito",
    descricao: "Workflow, secret, permissão e demais arquivos restritos do gate",
    quemAutoriza: "Welder",
    exigeHead: true,
  }),
  Object.freeze({
    id: "secret-permissao",
    descricao: "Criar ou alterar secret, permissão ou credencial",
    quemAutoriza: "Welder",
    exigeHead: true,
  }),
  Object.freeze({
    id: "custo",
    descricao: "Gastar dinheiro, mudar plano, comprar ou abrir conta paga",
    quemAutoriza: "Welder",
    exigeHead: false,
  }),
  Object.freeze({
    id: "politica-loja",
    descricao: "Preço à vista e demais regras comerciais da loja",
    quemAutoriza: "dona",
    exigeHead: false,
  }),
]);

export function itemParada(id) {
  return LISTA_PARADA.find((item) => item.id === id) ?? null;
}

function texto(valor) {
  return typeof valor === "string" && valor.trim() !== "";
}

// Date.parse sozinho aceita formatos locais e normaliza até 30 de fevereiro.
function instante(valor) {
  if (typeof valor !== "string" ||
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(valor)) {
    return NaN;
  }
  const dia = valor.slice(0, 10);
  const data = new Date(dia);
  if (!Number.isFinite(data.getTime()) || !data.toISOString().startsWith(dia)) return NaN;
  return Date.parse(valor);
}

function sha(valor) {
  return typeof valor === "string" && /^[a-f0-9]{40}$/i.test(valor);
}

export function avaliarAutorizacao(itemId, autorizacao, contexto = {}) {
  const regra = itemParada(itemId);
  const item = regra?.id ?? null;
  const parar = (motivo) => ({ autorizado: false, estado: "parado", item, motivo });
  if (!regra) return parar("item desconhecido: " + (texto(itemId) ? itemId : "id inválido"));
  if (!autorizacao || typeof autorizacao !== "object" || Array.isArray(autorizacao)) {
    return parar("autorização ausente ou inválida: silêncio não autoriza");
  }
  const { tipo, quem, quando, escopo, head, expiraEm } = autorizacao;
  if ("tipo" in autorizacao && tipo !== "explicita") {
    return parar("tipo de autorização não explícita: " + (texto(tipo) ? tipo : "inválido"));
  }

  if (!contexto || typeof contexto !== "object" || Array.isArray(contexto)) {
    return parar("contexto inválido");
  }
  const { agora = new Date() } = contexto;
  const atual = agora instanceof Date ? agora.getTime() : instante(agora);
  if (!Number.isFinite(atual)) return parar("agora inválido");

  if (!texto(quem)) return parar("quem ausente ou inválido");
  const nome = quem.trim().toLowerCase();
  const dona = regra.quemAutoriza === "dona" && ["mãe do welder", "mae-do-welder"].includes(nome);
  if (!dona && nome !== regra.quemAutoriza.toLowerCase()) {
    return parar("quem autoriza este item: " + regra.quemAutoriza);
  }
  const registro = instante(quando);
  if (!Number.isFinite(registro) || registro > atual) return parar("quando inválido ou no futuro");
  if (escopo !== item) return parar("escopo ausente ou diferente do item");

  // Nenhuma autorização pode valer indefinidamente para qualquer revisão.
  const temHead = "head" in autorizacao;
  const temPrazo = "expiraEm" in autorizacao;
  if (!temHead && !temPrazo) return parar("autorização sem vínculo");
  if (temPrazo && !(instante(expiraEm) > atual)) {
    return parar("autorização expirada ou expiraEm inválido");
  }
  // Mesmo quando opcional, um vínculo declarado precisa ser verificável.
  if (regra.exigeHead || temHead) {
    if (!sha(head) || !sha(contexto.head)) return parar("head ausente ou inválido");
    if (head.toLowerCase() !== contexto.head.toLowerCase()) return parar("head diferente");
  }
  return { autorizado: true, estado: "autorizado", item, motivo: null };
}

// Executor síncrono. Uma fila que não é array é erro de programação (TypeError).
// Isolamos entradas ruins e falhas individuais para preservar o restante da fila.
export function despacharFila(tarefas, contexto, executar) {
  if (!Array.isArray(tarefas)) throw new TypeError("tarefas deve ser um array");
  const executadas = [];
  const paradas = [];
  const falhas = [];
  for (const tarefa of tarefas) {
    const id = tarefa?.id;
    if (!texto(id)) {
      paradas.push({ id: null, item: itemParada(tarefa?.itemParada)?.id ?? null, motivo: "id inválido" });
      continue;
    }
    if (tarefa.itemParada != null) {
      const resultado = avaliarAutorizacao(tarefa.itemParada, tarefa.autorizacao, contexto);
      if (!resultado.autorizado) {
        paradas.push({ id, item: resultado.item, motivo: resultado.motivo });
        continue;
      }
    }
    try {
      executar(tarefa);
      executadas.push(id);
    } catch (err) {
      falhas.push({ id, erro: String(err?.message ?? err) });
    }
  }
  return { executadas, paradas, falhas };
}
