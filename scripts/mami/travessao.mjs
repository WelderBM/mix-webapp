import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const ALERTA_MIN = 5;
export const RECUPERACAO_MIN = 15;
export const HISTERESE_PP = 2;
export const JANELAS_POR_DIA_PADRAO = 3;
export const ORDEM_CORTE = Object.freeze([
  ["volume-revisao-extra", "Cortar volume e revisão extra"],
  ["documentacao-preparo", "Suspender documentação e preparo"],
  ["frente-nova-nao-essencial", "Cancelar abertura de frente não essencial"],
  ["paralelismo-menor-prioridade", "Pausar por prioridade, de P3 a P1"],
  ["degradar-effort-modelo", "Reduzir esforço ou modelo em recuperação ou com estado desconhecido"],
].map(([id, descricao], i) => Object.freeze({ ordem: i + 1, id, descricao })));

const HORA = 3600000;
const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const texto = (v) => typeof v === "string" && v.trim().length > 0;
const limiteValido = (v) => Number.isFinite(v) && v >= 0;
const positivo = (v) => Number.isFinite(v) && v > 0;
const percentual = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
const arredondar = (v) => Number(v.toFixed(2));
const iso = (ms) => Number.isFinite(ms) ? new Date(ms).toISOString() : null;

function instante(valor) {
  if (valor instanceof Date) return Date.prototype.getTime.call(valor);
  if (typeof valor !== "string") return NaN;
  const partes = /^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(valor);
  if (!partes) return NaN;
  // Date.parse normaliza silenciosamente alguns dias inexistentes.
  const [, ano, mes, dia] = partes;
  const data = new Date(0);
  data.setUTCFullYear(Number(ano), Number(mes) - 1, Number(dia));
  if (data.toISOString().slice(0, 10) !== valor.slice(0, 10)) return NaN;
  return Date.parse(valor);
}

function falhaPiso(campo) {
  return {
    ok: false, pisoPct: null, orcamentoPpPorJanela: null,
    gastoPermitidoPct5h: null, janelasAteReset: null, motivo: campo + " inválido",
  };
}

export function calcularTravessao(entrada) {
  return calcularPiso(entrada);
}

function calcularPiso(entrada, reset5h) {
  if (!objeto(entrada)) return falhaPiso("entrada");
  const {
    semanalRestantePct, semanalResetEm, agora, conversaoPpSemanalPorJanela,
    reservaSemanalPct = 0, janelasPorDia = JANELAS_POR_DIA_PADRAO, janelasAteResetSemanal,
  } = entrada;
  if (!percentual(semanalRestantePct)) return falhaPiso("semanalRestantePct");
  if (!percentual(reservaSemanalPct)) return falhaPiso("reservaSemanalPct");
  if (!positivo(conversaoPpSemanalPorJanela)) return falhaPiso("conversaoPpSemanalPorJanela");
  if (!positivo(janelasPorDia)) return falhaPiso("janelasPorDia");
  const inicio = instante(agora);
  if (!Number.isFinite(inicio)) return falhaPiso("agora");
  const resetSemanal = instante(semanalResetEm);
  if (!(resetSemanal > inicio)) return falhaPiso("semanalResetEm");
  // Conte as janelas desde o mesmo instante do saldo semanal reconstruído.
  const marco = janelasAteResetSemanal === undefined && reset5h > inicio
    ? Math.min(inicio, reset5h - 5 * HORA) : inicio;
  const dias = (resetSemanal - marco) / HORA / 24;
  const janelas = janelasAteResetSemanal === undefined ? Math.max(1, dias * janelasPorDia) : janelasAteResetSemanal;
  if (!positivo(janelas)) return falhaPiso("janelasAteResetSemanal");
  const orcamento = Math.max(0, semanalRestantePct - reservaSemanalPct) / janelas;
  const gasto = orcamento / conversaoPpSemanalPorJanela * 100;
  if (!Number.isFinite(gasto)) return falhaPiso("gastoPermitidoPct5h");
  return {
    ok: true, pisoPct: arredondar(Math.max(0, 100 - gasto)),
    orcamentoPpPorJanela: arredondar(orcamento), gastoPermitidoPct5h: arredondar(gasto),
    janelasAteReset: arredondar(janelas), motivo: null,
  };
}

export function taxaConsumo(amostras, agora) {
  const limite = instante(agora);
  const validos = [];
  if (Array.isArray(amostras)) {
    for (const amostra of amostras) {
      const em = instante(amostra?.em);
      if (em <= limite && percentual(amostra?.restante5hPct)) {
        validos.push({ em, pct: amostra.restante5hPct });
      }
    }
  }
  validos.sort((a, b) => a.em - b.em || b.pct - a.pct);
  const pontos = validos.filter((p, i) => p.em !== validos[i - 1]?.em);
  let inicio = 0;
  for (let i = 1; i < pontos.length; i++) {
    if (pontos[i].pct > pontos[i - 1].pct) inicio = i;
  }
  const amostrasUsadas = pontos.length - inicio;
  const primeira = pontos[inicio];
  const ultima = pontos.at(-1);
  if (amostrasUsadas < 2 || primeira.em === ultima.em) {
    return { ok: false, pctPorHora: null, amostrasUsadas, motivo: "intervalo de amostragem insuficiente" };
  }
  const pctPorHora = (primeira.pct - ultima.pct) * HORA / (ultima.em - primeira.em);
  return { ok: true, pctPorHora, amostrasUsadas, motivo: null };
}

export function avaliarAgente(leitura, opcoes = {}) {
  const agora = opcoes?.agora === undefined ? new Date() : opcoes.agora;
  const inicio = instante(agora);
  const { agente, janela5h, semanal, reservaSemanalPct = 0, conversaoPpSemanalPorJanela,
    janelasPorDia, janelasAteResetSemanal, amostras, taxaConsumoPctPorHora } = leitura ?? {};
  const reset = instante(janela5h?.resetEm);
  const restante = janela5h?.restantePct;
  // Reponha o consumo desta janela apenas para distribuir o orçamento.
  const semanalEfetivo = percentual(semanal?.restantePct) && percentual(restante) && positivo(conversaoPpSemanalPorJanela)
    ? Math.min(100, semanal.restantePct + (100 - restante) * conversaoPpSemanalPorJanela / 100)
    : null;
  const piso = calcularPiso({
    agora, semanalRestantePct: semanalEfetivo, semanalResetEm: semanal?.resetEm,
    reservaSemanalPct, conversaoPpSemanalPorJanela, janelasPorDia, janelasAteResetSemanal,
  }, reset);
  const motivos = [];
  const projecao = {
    restanteNoReset5hPct: null, cruzaPisoEm: null, minutosAteCruzamento: null,
    gastoSemanalProjetadoPorJanelaPp: null, orcamentoPpPorJanela: null,
  };
  const resultado = {
    agente: texto(agente) ? agente : null, estado: "desconhecido", pisoPct: piso.pisoPct,
    semanalEfetivoPct: semanalEfetivo === null ? null : arredondar(semanalEfetivo),
    restante5hPct: percentual(restante) ? restante : null, margemPp: null,
    reset5hEm: iso(reset), resetSemanalEm: iso(instante(semanal?.resetEm)),
    taxaConsumoPctPorHora: null, projecao, motivos, avaliadoEm: iso(inicio),
  };
  const { idadeMaximaLeituraMin = 15 } = opcoes ?? {};
  if (!Number.isFinite(inicio)) motivos.push("agora inválido");
  const idadeValida = limiteValido(idadeMaximaLeituraMin);
  if (!idadeValida) {
    motivos.push("idadeMaximaLeituraMin inválida");
  }
  if (leitura?.lidoEm !== undefined) {
    const lido = instante(leitura.lidoEm);
    if (!Number.isFinite(lido) || lido > inicio) motivos.push("leitura inválida: lidoEm inválido ou futuro");
    else if (idadeValida && inicio - lido > idadeMaximaLeituraMin * 60000) motivos.push("leitura velha");
  }
  if (!texto(agente)) motivos.push("agente inválido");
  if (!percentual(restante)) motivos.push("janela5h.restantePct inválido");
  if (Number.isFinite(inicio) && !(reset > inicio)) motivos.push("janela5h.resetEm inválido ou vencido");
  if (!positivo(conversaoPpSemanalPorJanela)) motivos.push("conversaoPpSemanalPorJanela inválido");
  if (!percentual(semanal?.restantePct)) motivos.push("semanalRestantePct inválido");
  if (!piso.ok && Number.isFinite(inicio) && semanalEfetivo !== null) motivos.push(piso.motivo);
  if (amostras !== undefined && !Array.isArray(amostras)) motivos.push("amostras deve ser um array");
  const taxa = taxaConsumoPctPorHora === undefined ? taxaConsumo(amostras, agora).pctPorHora : taxaConsumoPctPorHora;
  if (taxaConsumoPctPorHora !== undefined && (!Number.isFinite(taxa) || taxa < 0)) motivos.push("taxa de consumo inválida");
  if (motivos.length) return resultado;

  const margem = Number((restante - piso.pisoPct).toFixed(12));
  resultado.margemPp = margem;
  resultado.taxaConsumoPctPorHora = taxa;
  resultado.estado = "livre";
  if (semanal.restantePct <= reservaSemanalPct || restante <= piso.pisoPct) {
    resultado.estado = "bloqueado";
    motivos.push(semanal.restantePct <= reservaSemanalPct ? "reserva semanal atingida" : "piso 5h atingido");
  }
  if (taxa === null) {
    motivos.push("sem taxa de consumo: projeção indisponível");
    if (resultado.estado === "livre" && margem <= HISTERESE_PP) resultado.estado = "recuperacao";
    return resultado;
  }

  const horas = (reset - inicio) / HORA;
  projecao.orcamentoPpPorJanela = piso.orcamentoPpPorJanela;
  projecao.restanteNoReset5hPct = arredondar(Math.max(0, restante - taxa * horas));
  projecao.gastoSemanalProjetadoPorJanelaPp = arredondar(taxa * 5 * conversaoPpSemanalPorJanela / 100);
  // Antes de limitar a projeção a zero, detecte também o esgotamento com piso zero.
  if (resultado.estado === "livre" && taxa > 0 && margem + 1e-12 < taxa * horas) {
    const minutos = margem * 60 / taxa;
    projecao.minutosAteCruzamento = arredondar(minutos);
    projecao.cruzaPisoEm = iso(inicio + Math.round(minutos * 60000));
    if (minutos <= ALERTA_MIN) resultado.estado = "alerta";
    else if (minutos <= RECUPERACAO_MIN) resultado.estado = "recuperacao";
    motivos.push("cruzamento projetado em " + arredondar(minutos) + " min");
  }
  return resultado;
}

const essencial = (t) => t.essencial === true || t.prioridade === "P0";
const tarefaValida = (t) => texto(t?.id) && ["P0", "P1", "P2", "P3"].includes(t.prioridade);
const custoValido = (t) => t.custoEstimadoPct === undefined || percentual(t.custoEstimadoPct);
const estados = ["livre", "recuperacao", "alerta", "bloqueado", "desconhecido"];
const estadoDe = (a) => estados.includes(a?.estado) ? a.estado : "desconhecido";

export function podeDespachar(tarefa, avaliacao) {
  const id = tarefa?.id ?? null;
  const negar = (motivo) => ({ id, permitido: false, motivo });
  const permitir = (motivo) => ({ id, permitido: true, motivo });
  if (!tarefaValida(tarefa)) return negar("tarefa inválida");
  const { custoEstimadoPct: custo = 0 } = tarefa;
  if (!custoValido(tarefa)) return negar("custoEstimadoPct inválido");
  const estado = estadoDe(avaliacao);
  if (!essencial(tarefa) && estado !== "livre") return negar("estado " + estado);
  if (estado === "desconhecido") return permitir("alerta: estado desconhecido, continuidade essencial");
  if (estado === "bloqueado") {
    if (tarefa.tipo === "retomada" && custo === 0) return permitir("retomada sem custo");
    return negar("bloqueado aguardando reset " + (avaliacao.reset5hEm ?? "da janela"));
  }
  const { restante5hPct, pisoPct, projecao } = avaliacao;
  const cabe = (saldo) => percentual(saldo) && percentual(pisoPct) &&
    saldo - pisoPct + 1e-12 >= custo;
  if (!cabe(restante5hPct)) return negar("custo viola o piso 5h");
  const previsto = projecao?.restanteNoReset5hPct;
  if (!essencial(tarefa) && (projecao?.cruzaPisoEm != null || (previsto != null && !cabe(previsto)))) return negar("projeção viola o piso 5h");
  return permitir("custo dentro da margem");
}

function ordemCorte(tarefa, estado) {
  if (!tarefaValida(tarefa) || !custoValido(tarefa)) return 0;
  if (estado === "livre" || essencial(tarefa)) return null;
  if (["volume", "revisao-extra"].includes(tarefa.tipo)) return 1;
  if (["documentacao", "preparo"].includes(tarefa.tipo)) return 2;
  if (tarefa.estado !== "rodando") return 3;
  if (estado === "desconhecido") return 5;
  return estado === "recuperacao" && tarefa.prioridade === "P1" ? 5 : 4;
}

export function planejarDegradacao(tarefas, avaliacao) {
  if (!Array.isArray(tarefas)) throw new TypeError("tarefas deve ser um array");
  const estado = estadoDe(avaliacao);
  return tarefas.map((t) => {
    const ordem = ordemCorte(t, estado);
    const prioridade = ["P0", "P1", "P2", "P3"].indexOf(t?.prioridade);
    const id = t?.id ?? null;
    if (ordem === 0) return { id, prioridade, ordem, acao: "cancelar-despacho", motivo: "tarefa inválida" };
    if (ordem === null) return { id, prioridade, ordem, acao: "manter", motivo: essencial(t) ? "essencial" : "livre" };
    const acao = ordem === 5 ? "degradar-effort" : t.estado === "rodando" ? "pausar" : "cancelar-despacho";
    return { id, prioridade, ordem, acao, motivo: ORDEM_CORTE[ordem - 1].descricao };
  }).sort((a, b) => (a.ordem ?? Infinity) - (b.ordem ?? Infinity) ||
    b.prioridade - a.prioridade || compararId(a.id, b.id))
    .map(({ prioridade, ...acao }) => acao);
}

function compararId(a, b) {
  const x = texto(a) ? a : "";
  const y = texto(b) ? b : "";
  return x < y ? -1 : x > y ? 1 : 0;
}

export function transicionar(anterior, avaliacao, opcoes = {}) {
  const solicitado = instante(opcoes?.agora === undefined ? new Date() : opcoes.agora);
  const agora = Number.isFinite(solicitado) ? solicitado : instante(avaliacao?.avaliadoEm);
  const de = estados.includes(anterior?.estado) ? anterior.estado : null;
  let para = estadoDe(avaliacao);
  const semEvento = (estado) => ({ estado, eventos: [], log: [] });
  if (de === para || (de === null && para === "livre")) return semEvento(para);
  let motivo = avaliacao?.motivos?.[0] || para;
  if (para === "livre") {
    if (!Number.isFinite(avaliacao.margemPp) || avaliacao.margemPp < HISTERESE_PP) {
      if (de === "recuperacao") return semEvento(de);
      para = "recuperacao";
      motivo = "histerese: margem insuficiente para retomada";
    } else {
      motivo = instante(anterior.reset5hEm) <= agora ? "reset-janela" : "margem-restaurada";
    }
  }
  const tipo = para === "livre" ? "retomada-automatica" : "travessao-" + para;
  const agente = avaliacao?.agente ?? null;
  const em = iso(agora);
  const evento = { tipo, agente, de, para, em, motivo };
  const linha = `[travessao] ${tipo} agente=${agente} de=${de} para=${para} motivo=${motivo} em=${em}`;
  return { estado: para, eventos: [evento], log: [linha] };
}

const erroCli = (erro) => ({ codigo: 1, saida: { ok: false, erro } });

function argumentosValidos(argv) {
  return Array.isArray(argv) && argv[0] === "avaliar" &&
    (argv.length === 1 || (argv.length === 3 && argv[1] === "--file" && texto(argv[2])));
}

export function executarCli(argv, entradaTexto) {
  if (!argumentosValidos(argv)) return erroCli("uso: avaliar [--file caminho]");
  let entrada;
  try {
    entrada = JSON.parse(entradaTexto);
  } catch {
    return erroCli("JSON inválido");
  }
  if (!objeto(entrada?.leitura)) return erroCli("leitura ausente ou inválida");
  const { leitura, tarefas = [], anterior = null, agora = new Date() } = entrada;
  if (!Array.isArray(tarefas)) return erroCli("tarefas deve ser um array");
  if (!Number.isFinite(instante(agora))) return erroCli("agora inválido");
  const { idadeMaximaLeituraMin } = entrada;
  if (idadeMaximaLeituraMin !== undefined && !limiteValido(idadeMaximaLeituraMin)) {
    return erroCli("idadeMaximaLeituraMin inválida");
  }
  const avaliacao = avaliarAgente(leitura, { agora, idadeMaximaLeituraMin });
  const transicao = transicionar(anterior, avaliacao, { agora });
  // O despacho e o plano precisam respeitar a retenção por histerese.
  const efetiva = { ...avaliacao, estado: transicao.estado };
  const despachos = tarefas.map((t) => podeDespachar(t, efetiva));
  const degradacao = planejarDegradacao(tarefas, efetiva);
  return {
    codigo: efetiva.estado === "livre" ? 0 : 2,
    saida: { ok: true, avaliacao, despachos, degradacao, transicao },
  };
}

function main() {
  const argv = process.argv.slice(2);
  let resultado;
  try {
    const origem = argv[1] === "--file" ? argv[2] : 0;
    resultado = executarCli(argv, argumentosValidos(argv) ? readFileSync(origem, "utf8") : "");
  } catch {
    resultado = erroCli("falha ao ler entrada");
  }
  const { codigo, saida } = resultado;
  console.log(JSON.stringify(saida, null, 2));
  for (const linha of saida.transicao?.log ?? []) console.error(linha);
  process.exitCode = codigo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
