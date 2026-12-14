// #699: parte mecânica da qualidade da frente. A norma está no manual
// (seção 8, "Qualidade da frente: parada, integração e saída (#699)") e na
// rubrica ("Critério de severidade e aceite da issue (#699)"). Manter os
// números (teto de rodadas e SLAs) em sincronia com os dois documentos.
//
// Funções puras, sem I/O e sem relógio implícito: o tempo entra por
// parâmetro (ISO 8601 com fuso). Entrada inválida ou ausente fecha
// (fail-closed) e nunca libera merge, rodada, aceite ou resumo.
//
// Campos:
// - avaliarVeredito({ bloqueantes, importantes, menores, head, headAtual,
//   ciVerde, gateVerde }): contagens inteiras >= 0. menores é obrigatório
//   porque é registrado no veredito, mas não bloqueia. head e headAtual são
//   SHAs de 40 hex; ciVerde e gateVerde precisam ser exatamente true.
// - avaliarRodadas({ rodada, minutosDecorridos, limiteMinutos, motivoExtra,
//   usoRelido }): rodada é a próxima pretendida (1, 2, ...). limiteMinutos é
//   opcional; se vier, minutosDecorridos é obrigatório. O custo (travessão)
//   é conferido fora deste módulo; usoRelido registra que o uso foi relido.
// - detectarTimeout({ ultimoEventoEm, agora, reconhecidoEm }): reconhecidoEm
//   é opcional (null/undefined = não reconhecido). Reconhecimento anterior ao
//   último evento é de evento antigo e conta como não reconhecido.
// - avaliarAceite([{ id, evidencia }]): id e evidência texto não vazio, id único.
//   Buraco de array esparso conta como item inválido.
// - resumoPromocao([{ numero, titulo, risco, url }]): url do próprio PR
//   (https://github.com/<dono>/<repo>/pull/<numero>, número sem zero à
//   esquerda; dono e repo não podem ser "." nem ".."); risco em RISCOS.
//   Buraco de array esparso conta como entrada inválida.
export const TETO_RODADAS = 3;
export const SLA_RECONHECER_MIN = 5;
export const SLA_ALERTA_MIN = 15;
export const RISCOS = Object.freeze(["baixo", "medio", "alto"]);

const MINUTO_MS = 60_000;
// (?!\.\.?\/) barra segmento que é exatamente "." ou ".." (dono ou repo).
const URL_PR =
  /^https:\/\/github\.com\/(?!\.\.?\/)[A-Za-z0-9_.-]+\/(?!\.\.?\/)[A-Za-z0-9_.-]+\/pull\/(\d+)$/;

function texto(valor) {
  return typeof valor === "string" && valor.trim() !== "";
}

function objeto(valor) {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function ausente(valor) {
  return valor === undefined || valor === null;
}

function contagem(valor) {
  return Number.isInteger(valor) && valor >= 0;
}

function minutos(valor) {
  return Number.isFinite(valor) && valor >= 0;
}

function sha(valor) {
  return typeof valor === "string" && /^[a-f0-9]{40}$/i.test(valor);
}

// Date.parse sozinho aceita formatos locais e normaliza até 30 de fevereiro.
function instante(valor) {
  if (typeof valor !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(valor)) {
    return NaN;
  }
  const dia = valor.slice(0, 10);
  const data = new Date(dia);
  if (!Number.isFinite(data.getTime()) || !data.toISOString().startsWith(dia)) return NaN;
  return Date.parse(valor);
}

export function avaliarVeredito(entrada) {
  if (!objeto(entrada)) return { podeMergear: false, motivos: ["entrada inválida"] };
  const { bloqueantes, importantes, menores, head, headAtual, ciVerde, gateVerde } = entrada;
  const motivos = [];
  if (!contagem(bloqueantes)) motivos.push("bloqueantes ausente ou inválido");
  else if (bloqueantes > 0) motivos.push(`${bloqueantes} bloqueante(s) aberto(s)`);
  if (!contagem(importantes)) motivos.push("importantes ausente ou inválido");
  else if (importantes > 0) motivos.push(`${importantes} importante(s) aberto(s)`);
  if (!contagem(menores)) motivos.push("menores ausente ou inválido");
  if (!sha(head)) motivos.push("head do veredito não é SHA completo");
  if (!sha(headAtual)) motivos.push("head atual não é SHA completo");
  if (sha(head) && sha(headAtual) && head.toLowerCase() !== headAtual.toLowerCase()) {
    motivos.push("veredito de head antigo não vale para o head atual");
  }
  if (ciVerde !== true) motivos.push("CI não está verde no head");
  if (gateVerde !== true) motivos.push("gate não está verde");
  return { podeMergear: motivos.length === 0, motivos };
}

export function avaliarRodadas(entrada) {
  const escalar = (motivo) => ({ podeNovaRodada: false, escalar: true, motivo });
  if (!objeto(entrada)) return escalar("entrada inválida");
  const { rodada, minutosDecorridos, limiteMinutos, motivoExtra, usoRelido } = entrada;
  if (!Number.isInteger(rodada) || rodada < 1) return escalar("rodada ausente ou inválida");
  if (!ausente(limiteMinutos)) {
    if (!Number.isFinite(limiteMinutos) || limiteMinutos <= 0) return escalar("limite de tempo inválido");
    if (!minutos(minutosDecorridos)) return escalar("tempo decorrido ausente ou inválido");
    if (minutosDecorridos > limiteMinutos) {
      return escalar("circuit-breaker de tempo: limite estourado, escalar ao coordenador");
    }
  } else if (!ausente(minutosDecorridos) && !minutos(minutosDecorridos)) {
    return escalar("tempo decorrido inválido");
  }
  if (rodada <= TETO_RODADAS) {
    return { podeNovaRodada: true, escalar: false, motivo: `rodada ${rodada} de ${TETO_RODADAS}` };
  }
  if (texto(motivoExtra) && usoRelido === true) {
    return {
      podeNovaRodada: true,
      escalar: false,
      motivo: `rodada extra ${rodada}: motivo registrado e uso relido`,
    };
  }
  return escalar(`teto de ${TETO_RODADAS} rodadas atingido: escalar ao coordenador`);
}

export function detectarTimeout(entrada) {
  const invalido = (motivo) => ({ estado: "invalido", minutosSemEvento: null, motivo });
  if (!objeto(entrada)) return invalido("entrada inválida");
  const agora = instante(entrada.agora);
  if (!Number.isFinite(agora)) return invalido("agora ausente ou inválido");
  const ultimo = instante(entrada.ultimoEventoEm);
  if (!Number.isFinite(ultimo)) return invalido("último evento ausente ou inválido");
  if (ultimo > agora) return invalido("último evento no futuro");
  let reconhecido = false;
  if (!ausente(entrada.reconhecidoEm)) {
    const momento = instante(entrada.reconhecidoEm);
    if (!Number.isFinite(momento)) return invalido("reconhecimento inválido");
    if (momento > agora) return invalido("reconhecimento no futuro");
    reconhecido = momento >= ultimo;
  }
  const decorridos = (agora - ultimo) / MINUTO_MS;
  const minutosSemEvento = Math.floor(decorridos);
  if (decorridos >= SLA_ALERTA_MIN) {
    return {
      estado: "alerta",
      minutosSemEvento,
      motivo: `${SLA_ALERTA_MIN} min ou mais sem evento: alertar o coordenador com estado retomável`,
    };
  }
  if (!reconhecido && decorridos > SLA_RECONHECER_MIN) {
    return {
      estado: "reconhecimento-atrasado",
      minutosSemEvento,
      motivo: `evento sem reconhecimento há mais de ${SLA_RECONHECER_MIN} min`,
    };
  }
  return {
    estado: "ok",
    minutosSemEvento,
    motivo: reconhecido ? "evento reconhecido" : "dentro do prazo de reconhecimento",
  };
}

export function avaliarAceite(itens) {
  if (!Array.isArray(itens) || itens.length === 0) {
    return { completo: false, faltantes: ["lista de itens vazia ou inválida"] };
  }
  const faltantes = [];
  const vistos = new Set();
  // Laço por índice (não forEach): buraco de array esparso vira undefined
  // e cai como item inválido, em vez de ser pulado.
  for (let indice = 0; indice < itens.length; indice += 1) {
    const item = itens[indice];
    if (!objeto(item) || !texto(item.id)) {
      faltantes.push(`item ${indice + 1}: sem id`);
      continue;
    }
    const id = item.id.trim();
    if (vistos.has(id)) {
      faltantes.push(`${id}: id duplicado`);
      continue;
    }
    vistos.add(id);
    if (!texto(item.evidencia)) faltantes.push(`${id}: sem evidência`);
  }
  return { completo: faltantes.length === 0, faltantes };
}

export function resumoPromocao(prs) {
  if (!Array.isArray(prs) || prs.length === 0) {
    return { ok: false, linhas: [], motivos: ["lista de PRs vazia ou inválida"] };
  }
  const motivos = [];
  const linhas = [];
  const vistos = new Set();
  // Laço por índice (não forEach): buraco de array esparso vira entrada inválida.
  for (let indice = 0; indice < prs.length; indice += 1) {
    const pr = prs[indice];
    const posicao = `PR ${indice + 1}`;
    if (!objeto(pr)) {
      motivos.push(`${posicao}: entrada inválida`);
      continue;
    }
    const { numero, titulo, risco, url } = pr;
    const erros = [];
    const numeroValido = Number.isInteger(numero) && numero >= 1;
    if (!numeroValido) erros.push("número inválido");
    else if (vistos.has(numero)) erros.push("número duplicado");
    if (!texto(titulo) || /[\r\n]/.test(titulo)) erros.push("título ausente ou com quebra de linha");
    if (!RISCOS.includes(risco)) erros.push(`risco fora de ${RISCOS.join("|")}`);
    const link = typeof url === "string" ? URL_PR.exec(url) : null;
    if (!link) erros.push("link do PR inválido");
    // Comparação textual: /pull/0700 não vale para o PR 700.
    else if (numeroValido && link[1] !== String(numero)) erros.push("link não aponta para o PR informado");
    if (numeroValido) vistos.add(numero);
    if (erros.length > 0) {
      motivos.push(`${posicao}: ${erros.join(", ")}`);
      continue;
    }
    linhas.push(`- #${numero} ${titulo.trim()} — risco: ${risco} — ${url}`);
  }
  if (motivos.length > 0) return { ok: false, linhas: [], motivos };
  return { ok: true, linhas, motivos };
}
