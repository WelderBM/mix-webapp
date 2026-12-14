// #691: contrato de despacho de tarefa. Decide se a TAREFA pode ser
// despachada (Definition of Ready, dono exclusivo de arquivo) e como o
// ciclo confirma, registra checkpoints, retorna com evidência e escalona.
// Complementar ao despachante (#698), que decide se o AGENTE pode receber
// (cota/travessão). A qualidade da frente (rodadas correção↔revisão,
// veredito por head) continua em frente-qualidade.mjs (#699).
//
// Funções puras, sem I/O e sem relógio implícito: o tempo entra por
// parâmetro (ISO 8601 com fuso). Entrada inválida ou ausente fecha
// (fail-closed): nunca libera despacho, nunca fecha ciclo, e silêncio ou
// timeout nunca aprova. Este módulo não persiste nada, não inicia agente e
// não acorda ninguém: só devolve a decisão para quem chama executar.
//
// Campos:
// - despacho: { id, issue, criterio, aceite: [{ id, descricao }], dono,
//   arquivos: [paths relativos], porte, despachadoEm, tentativa, itemParada? }
// - reservas: [{ id, dono, arquivos, ativa }] vindas do registro de frentes
//   (entrada pura; este módulo não lê nem grava o registro). Em avaliarCiclo
//   só reservas ausentes (undefined) valem lista vazia; null barra.
// Identificadores (id, dono, aceite.id) não aceitam espaço nas pontas.
// Caminhos são comparados sem diferenciar maiúsculas de minúsculas.
// - confirmacao: { id, dono, confirmadoEm }
// - checkpoints: [{ id, dono, em, nota }]
// - retorno: { id, dono, retornadoEm, resultado, evidencias: [{ aceiteId, evidencia }] }
import { SLA_RECONHECER_MIN } from "./frente-qualidade.mjs";
import { itemParada } from "./parada.mjs";

export const TTL_BASE_MIN = 25;
export const PORTES = Object.freeze({ pequena: 1, media: 2, grande: 4 });
export const LIMITE_TENTATIVAS = 3;
export const VERSAO_LOG = 1;
export const TIPOS_LOG = Object.freeze(["despacho", "inicio", "checkpoint", "retorno", "escalonamento"]);
// Confirmação de início usa o mesmo SLA de reconhecimento do #699.
export const SLA_CONFIRMACAO_MIN = SLA_RECONHECER_MIN;
export const RESULTADOS = Object.freeze(["concluido", "falhou", "bloqueado"]);
// Ordem fixa de quem recebe o escalonamento antes de qualquer humano.
export const ORDEM_ESCALONAMENTO = Object.freeze(["coordenador", "revisor-chefe"]);
export const DESTINOS = Object.freeze(["coordenador", "revisor-chefe", "Welder", "dona"]);

const MINUTO_MS = 60_000;
const COORDENADOR = Object.freeze({ destino: "coordenador", acordarWelder: false, acordarDona: false });

function texto(valor) {
  return typeof valor === "string" && valor.trim() !== "";
}

// Identificador: texto não vazio e sem espaço nas pontas ("A1" ≠ " A1 ").
function identificador(valor) {
  return texto(valor) && valor === valor.trim();
}

function tentativaEsgotada(valor) {
  return Number.isInteger(valor) && valor > LIMITE_TENTATIVAS;
}

function objeto(valor) {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function ausente(valor) {
  return valor === undefined || valor === null;
}

// Date.parse sozinho aceita formatos locais e normaliza até 30 de fevereiro
// e T24:00. Hora 00-23, minuto/segundo 00-59 e fuso ±(00-14):(00-59).
function instante(valor) {
  if (typeof valor !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(valor)) {
    return NaN;
  }
  const dia = valor.slice(0, 10);
  const data = new Date(dia);
  if (!Number.isFinite(data.getTime()) || !data.toISOString().startsWith(dia)) return NaN;
  return Date.parse(valor);
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function tentativaValida(valor) {
  return Number.isInteger(valor) && valor >= 1 && valor <= LIMITE_TENTATIVAS;
}

// Caminho relativo ao repo, já normalizado: sem absoluto, sem drive, sem
// barra invertida, sem segmento vazio, "." ou "..". Devolve null se inválido.
function caminho(valor) {
  if (!texto(valor) || valor !== valor.trim()) return null;
  if (valor.includes("\\") || valor.startsWith("/") || /^[A-Za-z]:/.test(valor)) return null;
  const partes = valor.split("/");
  if (partes.some((parte) => parte === "" || parte === "." || parte === "..")) return null;
  return partes.join("/");
}

// Mesmo caminho ou diretório ancestral, com fronteira de segmento:
// "a/b" colide com "a/b/c", mas "a/b" não colide com "a/bc". Sem diferenciar
// caixa: "Scripts/Mami" colide com "scripts/mami/x.mjs" (fail-closed em
// sistema de arquivos case-insensitive).
function sobrepoe(a, b) {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

function validarArquivos(lista) {
  const arquivos = [];
  if (!Array.isArray(lista) || lista.length === 0) {
    return { arquivos, erros: ["arquivos ausentes: declare os arquivos-alvo"] };
  }
  const erros = [];
  const vistos = new Set();
  // Laço por índice: buraco de array esparso vira caminho inválido.
  for (let indice = 0; indice < lista.length; indice += 1) {
    const alvo = caminho(lista[indice]);
    if (alvo === null) {
      erros.push(`arquivo ${indice + 1}: caminho relativo inválido (absoluto, "..", "." ou vazio)`);
      continue;
    }
    // Duplicado comparado sem caixa; a grafia original segue no retorno.
    const chave = alvo.toLowerCase();
    if (vistos.has(chave)) {
      erros.push(`arquivo duplicado: ${alvo}`);
      continue;
    }
    vistos.add(chave);
    arquivos.push(alvo);
  }
  return { arquivos, erros };
}

function validarAceite(aceite) {
  if (!Array.isArray(aceite) || aceite.length === 0) {
    return ["aceite vazio ou inválido: liste os itens verificáveis"];
  }
  const erros = [];
  const vistos = new Set();
  for (let indice = 0; indice < aceite.length; indice += 1) {
    const item = aceite[indice];
    if (!objeto(item) || !identificador(item.id)) {
      erros.push(`aceite ${indice + 1}: sem id válido (texto sem espaço nas pontas)`);
      continue;
    }
    if (vistos.has(item.id)) {
      erros.push(`aceite ${item.id}: id duplicado`);
      continue;
    }
    vistos.add(item.id);
    if (!texto(item.descricao)) erros.push(`aceite ${item.id}: sem descrição`);
  }
  return erros;
}

function conflitosDeDono(id, dono, arquivos, reservas) {
  if (!Array.isArray(reservas)) return ["reservas inválidas: não dá para provar dono exclusivo"];
  const motivos = [];
  for (let indice = 0; indice < reservas.length; indice += 1) {
    const reserva = reservas[indice];
    const posicao = `reserva ${indice + 1}`;
    if (!objeto(reserva) || typeof reserva.ativa !== "boolean") {
      motivos.push(`${posicao}: inválida (ativa precisa ser booleano)`);
      continue;
    }
    if (!reserva.ativa) continue;
    if (!identificador(reserva.id) || !identificador(reserva.dono)) {
      motivos.push(`${posicao}: ativa sem id ou dono válido`);
      continue;
    }
    // Fail-closed: arquivos da reserva são validados antes de qualquer dispensa,
    // inclusive a da própria frente.
    const alvo = validarArquivos(reserva.arquivos);
    if (alvo.erros.length > 0) {
      motivos.push(`${posicao} (${reserva.id}): arquivos inválidos, dono exclusivo não verificável`);
      continue;
    }
    if (reserva.id === id) {
      // A própria frente (mesmo id E mesmo dono) não conflita consigo mesma.
      if (identificador(dono) && reserva.dono === dono) continue;
      motivos.push(
        `conflito de dono exclusivo: frente ${reserva.id} ainda reservada por ${reserva.dono}`,
      );
    }
    for (const meu of arquivos) {
      for (const dele of alvo.arquivos) {
        if (sobrepoe(meu, dele)) {
          motivos.push(
            `conflito de dono exclusivo: ${meu} colide com ${dele} reservado por ${reserva.dono} (frente ${reserva.id})`,
          );
        }
      }
    }
  }
  return motivos;
}

export function ttlParaPorte(porte) {
  if (typeof porte !== "string" || !Object.prototype.hasOwnProperty.call(PORTES, porte)) return null;
  return TTL_BASE_MIN * PORTES[porte];
}

export function validarDoR(despacho, reservas = []) {
  if (!objeto(despacho)) {
    return { podeDespachar: false, motivos: ["despacho ausente ou inválido"], ttlMinutos: null, expiraEm: null };
  }
  const { id, issue, criterio, aceite, dono, arquivos, porte, despachadoEm, tentativa } = despacho;
  const motivos = [];
  if (!identificador(id)) motivos.push("id ausente ou inválido (texto sem espaço nas pontas)");
  if (!Number.isInteger(issue) || issue <= 0) motivos.push("issue deve ser inteiro positivo");
  if (!texto(criterio)) motivos.push("critério ausente");
  motivos.push(...validarAceite(aceite));
  if (!identificador(dono)) motivos.push("dono ausente ou inválido (texto sem espaço nas pontas)");
  const alvo = validarArquivos(arquivos);
  motivos.push(...alvo.erros);
  const ttlMinutos = ttlParaPorte(porte);
  if (ttlMinutos === null) motivos.push(`porte fora de ${Object.keys(PORTES).join("|")}`);
  const inicio = instante(despachadoEm);
  if (!Number.isFinite(inicio)) motivos.push("despachadoEm ausente ou não é ISO 8601 com fuso");
  if (!Number.isInteger(tentativa) || tentativa < 1) {
    motivos.push(`tentativa deve ser inteiro entre 1 e ${LIMITE_TENTATIVAS}`);
  } else if (tentativa > LIMITE_TENTATIVAS) {
    motivos.push(`tentativa ${tentativa} acima do limite de ${LIMITE_TENTATIVAS}: escalonar, não redespachar`);
  }
  if (!ausente(despacho.itemParada) && itemParada(despacho.itemParada) === null) {
    motivos.push(`itemParada desconhecido na lista de parada: ${String(despacho.itemParada)}`);
  }
  motivos.push(...conflitosDeDono(id, dono, alvo.arquivos, reservas));
  const expiraEm = ttlMinutos !== null && Number.isFinite(inicio)
    ? iso(inicio + ttlMinutos * MINUTO_MS)
    : null;
  return { podeDespachar: motivos.length === 0, motivos, ttlMinutos, expiraEm };
}

export function decidirEscalonamento(entrada) {
  const montar = (destino, motivo, regra = null) => ({
    escalonar: true,
    destino,
    ordem: regra ? [...ORDEM_ESCALONAMENTO, regra.quemAutoriza] : [...ORDEM_ESCALONAMENTO],
    acordarWelder: regra !== null && regra.quemAutoriza === "Welder",
    acordarDona: regra !== null && regra.quemAutoriza === "dona",
    motivo,
  });
  if (!objeto(entrada)) return montar("coordenador", "entrada inválida: escalonar ao coordenador");
  const { motivo, tentativa } = entrada;
  if (!texto(motivo)) return montar("coordenador", "motivo ausente: escalonar ao coordenador");
  if (!Number.isInteger(tentativa) || tentativa < 1) {
    return montar("coordenador", `tentativa inválida: escalonar ao coordenador (${motivo})`);
  }
  if (!ausente(entrada.itemParada)) {
    const regra = itemParada(entrada.itemParada);
    if (regra === null) {
      return montar("coordenador", `itemParada desconhecido: escalonar ao coordenador (${motivo})`);
    }
    return montar(
      regra.quemAutoriza,
      `item da lista de parada ${regra.id}: só ${regra.quemAutoriza} autoriza (${motivo})`,
      regra,
    );
  }
  if (tentativa < LIMITE_TENTATIVAS) {
    return montar(
      "coordenador",
      `tentativa ${tentativa} de ${LIMITE_TENTATIVAS}: coordenador redespacha a outro agente, preferindo outro fornecedor (${motivo})`,
    );
  }
  return montar(
    "revisor-chefe",
    `tentativas esgotadas (${tentativa} de ${LIMITE_TENTATIVAS}): impasse vai ao revisor-chefe (${motivo})`,
  );
}

function conferirEvidencias(aceite, evidencias) {
  if (!Array.isArray(evidencias) || evidencias.length === 0) {
    return ["evidências ausentes: retorno sem evidência não fecha"];
  }
  const esperados = new Set(aceite.map((item) => item.id));
  const cobertos = new Set();
  const motivos = [];
  for (let indice = 0; indice < evidencias.length; indice += 1) {
    const item = evidencias[indice];
    if (!objeto(item) || !texto(item.aceiteId)) {
      motivos.push(`evidência ${indice + 1}: sem aceiteId`);
      continue;
    }
    if (!esperados.has(item.aceiteId)) {
      motivos.push(`evidência ${indice + 1}: aceiteId desconhecido ${item.aceiteId}`);
      continue;
    }
    if (cobertos.has(item.aceiteId)) {
      motivos.push(`${item.aceiteId}: evidência duplicada`);
      continue;
    }
    cobertos.add(item.aceiteId);
    if (!texto(item.evidencia)) motivos.push(`${item.aceiteId}: evidência vazia`);
  }
  for (const id of esperados) {
    if (!cobertos.has(id)) motivos.push(`${id}: sem evidência`);
  }
  return motivos;
}

export function validarRetorno(despacho, retorno) {
  const dor = validarDoR(despacho);
  const motivos = [];
  if (!dor.podeDespachar) {
    motivos.push(...dor.motivos.map((motivo) => `despacho inválido: ${motivo}`));
  } else if (!objeto(retorno)) {
    motivos.push("retorno ausente ou inválido: silêncio não fecha");
  } else {
    if (retorno.id !== despacho.id) motivos.push("retorno de outro despacho (id não confere)");
    if (retorno.dono !== despacho.dono) motivos.push("retorno de outro dono: dono exclusivo não confere");
    const inicio = instante(despacho.despachadoEm);
    const expira = inicio + dor.ttlMinutos * MINUTO_MS;
    const momento = instante(retorno.retornadoEm);
    if (!Number.isFinite(momento)) {
      motivos.push("retornadoEm ausente ou não é ISO 8601 com fuso");
    } else if (momento < inicio) {
      motivos.push("retorno anterior ao despacho");
    } else if (momento > expira) {
      motivos.push(
        `circuit-breaker: retorno tardio após ${dor.expiraEm} (TTL ${dor.ttlMinutos} min) não fecha`,
      );
    }
    if (!RESULTADOS.includes(retorno.resultado)) {
      motivos.push(`resultado fora de ${RESULTADOS.join("|")}`);
    } else if (retorno.resultado !== "concluido") {
      motivos.push(`resultado ${retorno.resultado} não fecha`);
    } else {
      motivos.push(...conferirEvidencias(despacho.aceite, retorno.evidencias));
    }
  }
  if (motivos.length === 0) return { podeFechar: true, escalonar: false, escalonamento: null, motivos };
  const tentativa = objeto(despacho) ? despacho.tentativa : undefined;
  // Erro de preenchimento de DoR não acorda humanos: vai ao coordenador.
  // Exceção: tentativa acima do limite segue a ordem com item de parada.
  const escalonamento = !dor.podeDespachar && !tentativaEsgotada(tentativa)
    ? {
        escalonar: true,
        destino: "coordenador",
        ordem: [...ORDEM_ESCALONAMENTO],
        acordarWelder: false,
        acordarDona: false,
        motivo: `despacho inválido: escalonar ao coordenador sem acordar humanos (${motivos[0]})`,
      }
    : decidirEscalonamento({
        motivo: motivos[0],
        tentativa,
        itemParada: objeto(despacho) ? despacho.itemParada : undefined,
      });
  return { podeFechar: false, escalonar: true, escalonamento, motivos };
}

function erroConfirmacao(despacho, confirmacao, inicio, agora) {
  if (!objeto(confirmacao)) return "confirmação inválida";
  if (confirmacao.id !== despacho.id) return "confirmação de outro despacho (id não confere)";
  if (confirmacao.dono !== despacho.dono) return "confirmação de outro dono: dono exclusivo não confere";
  const momento = instante(confirmacao.confirmadoEm);
  if (!Number.isFinite(momento)) return "confirmadoEm ausente ou não é ISO 8601 com fuso";
  if (momento < inicio) return "confirmação anterior ao despacho";
  if (momento > agora) return "confirmação no futuro em relação a agora";
  if (momento > inicio + SLA_CONFIRMACAO_MIN * MINUTO_MS) {
    return `confirmação fora do SLA de ${SLA_CONFIRMACAO_MIN} min`;
  }
  return null;
}

function erroCheckpoint(despacho, checkpoint, confirmadoEm, agora) {
  if (!objeto(checkpoint)) return "inválido";
  if (checkpoint.id !== despacho.id) return "de outro despacho";
  if (checkpoint.dono !== despacho.dono) return "de outro dono";
  if (!texto(checkpoint.nota)) return "sem nota";
  const momento = instante(checkpoint.em);
  if (!Number.isFinite(momento)) return "em ausente ou inválido";
  if (momento < confirmadoEm) return "anterior à confirmação de início";
  if (momento > agora) return "no futuro em relação a agora";
  return null;
}

function atrasosDeCheckpoint(marcos, intervaloMs) {
  const motivos = [];
  for (let indice = 1; indice < marcos.length; indice += 1) {
    const lacuna = marcos[indice] - marcos[indice - 1];
    if (lacuna > intervaloMs) {
      motivos.push(
        `checkpoint atrasado: ${Math.floor(lacuna / MINUTO_MS)} min sem evento entre ` +
          `${iso(marcos[indice - 1])} e ${iso(marcos[indice])} (intervalo ${intervaloMs / MINUTO_MS} min)`,
      );
    }
  }
  return motivos;
}

function sinais(escalonamento) {
  return {
    escalonar: true,
    destinoEscalonamento: escalonamento.destino,
    acordarWelder: escalonamento.acordarWelder,
    acordarDona: escalonamento.acordarDona,
  };
}

// Máquina de estados pura do ciclo. Escolha documentada: atraso de
// checkpoint durante a execução escalona ao coordenador, mas um retorno
// válido com evidência completa dentro do TTL ainda fecha; o atraso fica
// registrado em motivos sem barrar o fechamento (a evidência prova o aceite,
// o checkpoint só prova vida).
export function avaliarCiclo(entrada) {
  const base = {
    estado: null,
    podeDespachar: false,
    podeFechar: false,
    escalonar: false,
    destinoEscalonamento: null,
    acordarWelder: false,
    acordarDona: false,
    motivos: [],
    ttlMinutos: null,
    expiraEm: null,
    proximoCheckpointEm: null,
  };
  if (!objeto(entrada)) return { ...base, estado: "barrado-dor", motivos: ["entrada inválida"] };
  const { despacho, confirmacao, checkpoints, retorno } = entrada;
  // Só reservas ausentes valem lista vazia; null barra (fail-closed), como em validarDoR.
  const reservas = entrada.reservas === undefined ? [] : entrada.reservas;
  const dor = validarDoR(despacho, reservas);
  const comum = { ...base, ttlMinutos: dor.ttlMinutos, expiraEm: dor.expiraEm };
  const escalonado = (motivos, escalonamento) => ({
    ...comum,
    estado: "escalonado",
    motivos,
    ...sinais(escalonamento),
  });

  if (!dor.podeDespachar) {
    const tentativa = objeto(despacho) ? despacho.tentativa : undefined;
    // Tentativa acima do limite: além de barrar, o impasse sobe.
    // O item de parada decide se acorda quem autoriza; desconhecido cai no coordenador.
    if (tentativaEsgotada(tentativa)) {
      const esc = decidirEscalonamento({
        motivo: "tentativas esgotadas na entrada",
        tentativa,
        itemParada: despacho.itemParada,
      });
      return { ...comum, estado: "barrado-dor", motivos: dor.motivos, ...sinais(esc) };
    }
    return { ...comum, estado: "barrado-dor", motivos: dor.motivos };
  }

  const viaContrato = (motivo) =>
    decidirEscalonamento({ motivo, tentativa: despacho.tentativa, itemParada: despacho.itemParada });
  const inicio = instante(despacho.despachadoEm);
  const expira = inicio + dor.ttlMinutos * MINUTO_MS;
  const agora = instante(entrada.agora);
  if (!Number.isFinite(agora)) {
    return escalonado(["agora ausente ou inválido: estado inválido, nunca libera"], COORDENADOR);
  }
  if (agora < inicio) {
    return escalonado(["agora anterior ao despacho: estado inválido, nunca libera"], COORDENADOR);
  }

  const motivos = [];
  let confirmadoEm = NaN;
  if (!ausente(confirmacao)) {
    const erro = erroConfirmacao(despacho, confirmacao, inicio, agora);
    if (erro) motivos.push(`confirmação ignorada: ${erro}`);
    else confirmadoEm = instante(confirmacao.confirmadoEm);
  }
  if (!Number.isFinite(confirmadoEm)) {
    const limite = inicio + SLA_CONFIRMACAO_MIN * MINUTO_MS;
    if (!ausente(retorno)) motivos.push("retorno sem confirmação de início não fecha");
    if (agora > limite) {
      const motivo = `silêncio não aprova: sem confirmação de início válida em ${SLA_CONFIRMACAO_MIN} min`;
      motivos.push(motivo);
      return escalonado(motivos, viaContrato(motivo));
    }
    motivos.push(`aguardando confirmação de início até ${iso(limite)}`);
    return { ...comum, estado: "aguardando-confirmacao", podeDespachar: true, motivos };
  }

  const intervaloMs = Math.ceil(dor.ttlMinutos / 3) * MINUTO_MS;
  const marcos = [];
  if (!ausente(checkpoints)) {
    if (!Array.isArray(checkpoints)) {
      return escalonado([...motivos, "checkpoints inválidos: não é lista"], COORDENADOR);
    }
    for (let indice = 0; indice < checkpoints.length; indice += 1) {
      const erro = erroCheckpoint(despacho, checkpoints[indice], confirmadoEm, agora);
      if (erro) motivos.push(`checkpoint ${indice + 1} ignorado: ${erro}`);
      else marcos.push(instante(checkpoints[indice].em));
    }
  }
  marcos.sort((a, b) => a - b);

  if (!ausente(retorno)) {
    const resultado = validarRetorno(despacho, retorno);
    if (!resultado.podeFechar) {
      return escalonado([...motivos, ...resultado.motivos], resultado.escalonamento);
    }
    const momento = instante(retorno.retornadoEm);
    if (momento > agora) {
      return escalonado([...motivos, "retorno no futuro em relação a agora: estado inválido"], COORDENADOR);
    }
    if (momento < confirmadoEm) {
      return escalonado([...motivos, "retorno anterior à confirmação de início"], COORDENADOR);
    }
    // Retorno é terminal: checkpoint válido depois dele é inconsistência, não fecha.
    const posteriores = marcos.filter((marco) => marco > momento);
    if (posteriores.length > 0) {
      return escalonado(
        [
          ...motivos,
          `checkpoint posterior ao retorno (${iso(posteriores[0])} > ${iso(momento)}): inconsistência temporal, não fecha`,
        ],
        COORDENADOR,
      );
    }
    const linhaDoTempo = [confirmadoEm, ...marcos, momento];
    const registrados = atrasosDeCheckpoint(linhaDoTempo, intervaloMs)
      .map((motivo) => `${motivo} (registrado; não barra o fechamento)`);
    return {
      ...comum,
      estado: "fechado",
      podeDespachar: true,
      podeFechar: true,
      motivos: [...motivos, ...registrados],
    };
  }

  if (agora > expira) {
    const motivo = `circuit-breaker: TTL de ${dor.ttlMinutos} min estourado em ${dor.expiraEm} sem retorno válido`;
    motivos.push(motivo);
    return escalonado(motivos, viaContrato(motivo));
  }
  const ultimo = Math.max(confirmadoEm, ...marcos);
  const proximo = ultimo + intervaloMs;
  if (agora > proximo) {
    motivos.push(
      `checkpoint atrasado: sem evento desde ${iso(ultimo)} (intervalo ${intervaloMs / MINUTO_MS} min)`,
    );
    return escalonado(motivos, COORDENADOR);
  }
  return {
    ...comum,
    estado: "em-execucao",
    podeDespachar: true,
    motivos,
    proximoCheckpointEm: iso(Math.min(proximo, expira)),
  };
}

function errosEvento(evento) {
  if (!objeto(evento)) return ["evento não é objeto"];
  const erros = [];
  if (evento.versao !== VERSAO_LOG) erros.push(`versao deve ser ${VERSAO_LOG}`);
  if (!TIPOS_LOG.includes(evento.tipo)) erros.push(`tipo fora de ${TIPOS_LOG.join("|")}`);
  if (!identificador(evento.id)) erros.push("id ausente");
  if (!Number.isFinite(instante(evento.em))) erros.push("em ausente ou não é ISO 8601 com fuso");
  if (!identificador(evento.dono)) erros.push("dono ausente");
  if (evento.tipo === "despacho") {
    if (!Number.isInteger(evento.issue) || evento.issue <= 0) erros.push("issue inválida");
    if (ttlParaPorte(evento.porte) === null) erros.push("porte inválido");
    erros.push(...validarArquivos(evento.arquivos).erros);
    if (!tentativaValida(evento.tentativa)) erros.push("tentativa inválida");
  } else if (evento.tipo === "checkpoint") {
    if (!texto(evento.nota)) erros.push("checkpoint sem nota");
  } else if (evento.tipo === "retorno") {
    if (!RESULTADOS.includes(evento.resultado)) {
      erros.push(`resultado ausente ou fora de ${RESULTADOS.join("|")}`);
    }
    const { evidencias } = evento;
    if (evento.resultado === "concluido" && (!Array.isArray(evidencias) || evidencias.length === 0)) {
      erros.push("retorno concluido sem evidências");
    } else if (!ausente(evidencias)) {
      if (!Array.isArray(evidencias)) {
        erros.push("evidencias não é lista");
      } else {
        const vistos = new Set();
        for (let indice = 0; indice < evidencias.length; indice += 1) {
          const item = evidencias[indice];
          if (!objeto(item) || !identificador(item.aceiteId) || !texto(item.evidencia)) {
            erros.push(`evidência ${indice + 1} inválida`);
            continue;
          }
          if (vistos.has(item.aceiteId)) {
            erros.push(`evidência ${indice + 1}: aceiteId ${item.aceiteId} duplicado`);
            continue;
          }
          vistos.add(item.aceiteId);
        }
      }
    }
  } else if (evento.tipo === "escalonamento") {
    if (!DESTINOS.includes(evento.destino)) erros.push(`destino fora de ${DESTINOS.join("|")}`);
    if (!texto(evento.motivo)) erros.push("escalonamento sem motivo");
  }
  return erros;
}

export function formatarLog(evento) {
  if (errosEvento(evento).length > 0) return null;
  try {
    const linha = JSON.stringify(evento);
    if (typeof linha !== "string" || linha.includes("\n")) return null;
    // Ida e volta: o que sai precisa ser aceito por parseLog.
    if (errosEvento(JSON.parse(linha)).length > 0) return null;
    return linha;
  } catch {
    return null;
  }
}

export function parseLog(textoLog) {
  if (typeof textoLog !== "string") return { ok: false, eventos: [], erros: ["log não é texto"] };
  const erros = [];
  const itens = [];
  const linhas = textoLog.split(/\r?\n/);
  for (let indice = 0; indice < linhas.length; indice += 1) {
    const linha = linhas[indice];
    if (linha.trim() === "") continue;
    const numero = indice + 1;
    let evento;
    try {
      evento = JSON.parse(linha);
    } catch {
      erros.push(`linha ${numero}: JSON inválido`);
      continue;
    }
    const problemas = errosEvento(evento);
    if (problemas.length > 0) {
      erros.push(`linha ${numero}: ${problemas.join(", ")}`);
      continue;
    }
    itens.push({ numero, evento });
  }
  if (itens.length === 0 && erros.length === 0) erros.push("log vazio");

  if (itens.length > 0) {
    const primeiro = itens[0].evento;
    if (primeiro.tipo !== "despacho") erros.push("primeiro evento deve ser despacho");
    // Retorno concluido precisa caber em despacho.em + TTL do porte (limite exato incluído).
    const ttl = primeiro.tipo === "despacho" ? ttlParaPorte(primeiro.porte) : null;
    const limiteTtl = ttl === null ? NaN : instante(primeiro.em) + ttl * MINUTO_MS;
    let anterior = -Infinity;
    let temInicio = false;
    let temRetorno = false;
    let terminal = null;
    // Depois de retorno falhou/bloqueado só cabe o escalonamento que o segue.
    let soEscalonamento = null;
    for (let indice = 0; indice < itens.length; indice += 1) {
      const { numero, evento } = itens[indice];
      const onde = `linha ${numero}`;
      if (evento.id !== primeiro.id) erros.push(`${onde}: id diferente do despacho`);
      if (evento.dono !== primeiro.dono) erros.push(`${onde}: dono diferente do despacho`);
      const momento = instante(evento.em);
      if (momento < anterior) erros.push(`${onde}: fora de ordem cronológica`);
      anterior = Math.max(anterior, momento);
      if (terminal !== null) {
        erros.push(`${onde}: evento após ${terminal} (terminal)`);
      } else if (soEscalonamento !== null && evento.tipo !== "escalonamento") {
        erros.push(`${onde}: após ${soEscalonamento} só cabe escalonamento`);
      }
      if (evento.tipo === "despacho") {
        if (indice > 0) erros.push(`${onde}: despacho repetido ou fora da primeira posição`);
      } else if (evento.tipo === "inicio") {
        if (temInicio) erros.push(`${onde}: inicio repetido`);
        temInicio = true;
      } else if (evento.tipo === "checkpoint") {
        if (!temInicio) erros.push(`${onde}: checkpoint antes do inicio`);
      } else if (evento.tipo === "retorno") {
        if (!temInicio) erros.push(`${onde}: retorno antes do inicio`);
        if (temRetorno) erros.push(`${onde}: retorno repetido`);
        temRetorno = true;
        if (evento.resultado === "concluido") {
          if (!(momento <= limiteTtl)) {
            erros.push(`${onde}: retorno concluido fora do TTL (circuit-breaker), não fecha`);
          }
          terminal = "retorno concluido";
        } else {
          soEscalonamento = `retorno ${evento.resultado}`;
        }
      } else if (evento.tipo === "escalonamento") {
        terminal = "escalonamento";
      }
    }
  }
  return { ok: erros.length === 0, eventos: itens.map((item) => item.evento), erros };
}
