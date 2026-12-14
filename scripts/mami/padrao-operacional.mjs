import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CADENCIA_PADRAO_HORAS = 6;
export const FUSO_OPERACIONAL = 'America/Boa_Vista';

const CAMINHO_PADRAO_DEFAULT = 'docs/fluxo/padrao-operacional.md';
const CADENCIA_MIN_HORAS = 1;
const CADENCIA_MAX_HORAS = 168;
const MS_POR_HORA = 60 * 60 * 1000;
const OFFSET_BOA_VISTA_MS = -4 * MS_POR_HORA;

const ESTADOS_FILA = new Set(['aguardando', 'despachada', 'bloqueada', 'concluida']);
const ESTADOS_ISSUE = new Set(['open', 'closed']);
const ESTADOS_PR = new Set(['open', 'closed', 'merged']);
const REGEX_DONO_MULTIPLO = /[,;+/&|]|\s+(?:e|ou|and)\s+/i;
const DONOS_PLACEHOLDER = new Set(['?', 'tbd', 'a definir', 'turma', 'equipe', 'todos']);
const REGEX_SHA40 = /^[0-9a-f]{40}$/i;
const REGEX_SECAO_RELEITURA_GERAL = /^##\s+Releitura\b/i;
const REGEX_SECAO_RELEITURA_EXATA = /^##\s+Releitura\s+obrigatória\s+no\s+início\s+de\s+ciclo\s*$/i;
const REGEX_ITEM_RELEITURA_RELER = /^\s*-\s+\[([ xX])\]\s+.*\breler\b/i;
const REGEX_SECAO_PROXIMOS_PASSOS = /^##\s+Pr[oó]ximos\s+passos\s*$/i;

function parseDataIso(valor) {
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!match) return null;

  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;

  // Date.UTC ajusta datas inexistentes (ex.: 2026-02-30 -> 2026-03-02); conferir os componentes barra falsos positivos.
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    data.getUTCFullYear() !== ano ||
    data.getUTCMonth() !== mes - 1 ||
    data.getUTCDate() !== dia
  ) {
    return null;
  }

  return texto;
}

function formatarDataBoaVista(data) {
  // America/Boa_Vista opera em UTC-4 fixo (sem horário de verão).
  const deslocada = new Date(data.getTime() + OFFSET_BOA_VISTA_MS);
  const ano = String(deslocada.getUTCFullYear()).padStart(4, '0');
  const mes = String(deslocada.getUTCMonth() + 1).padStart(2, '0');
  const dia = String(deslocada.getUTCDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function parseInstanteMs(valor) {
  if (valor instanceof Date) {
    const ms = valor.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  if (!texto) return null;

  // Exige data, hora e offset explícito (Z ou ±HH:MM); data-only ou timestamp sem offset são inválidos.
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/i.exec(
      texto,
    );
  if (!match) return null;
  if (!parseDataIso(match[1])) return null;

  const hora = Number(match[2]);
  const minuto = Number(match[3]);
  const segundo = match[4] !== undefined ? Number(match[4]) : 0;
  if (hora > 23 || minuto > 59 || segundo > 59) return null;

  if (match[6].toUpperCase() !== 'Z') {
    const offHora = Number(match[6].slice(1, 3));
    const offMinuto = Number(match[6].slice(4, 6));
    if (offHora > 23 || offMinuto > 59) return null;
  }

  const isoNormalizado = texto.replace(' ', 'T');
  const ms = Date.parse(isoNormalizado);
  return Number.isNaN(ms) ? null : ms;
}

function resolverHojeIso(hoje) {
  if (hoje === undefined || hoje === null) {
    return formatarDataBoaVista(new Date());
  }
  if (hoje instanceof Date) {
    if (Number.isNaN(hoje.getTime())) {
      throw new Error('Data de referência (hoje) inválida.');
    }
    return formatarDataBoaVista(hoje);
  }
  const iso = parseDataIso(hoje);
  if (iso) {
    return iso;
  }
  const instanteMs = parseInstanteMs(hoje);
  if (instanteMs !== null) {
    return formatarDataBoaVista(new Date(instanteMs));
  }
  throw new Error(`Data de referência (hoje) inválida: ${String(hoje)}`);
}

function normalizarShaValido(valor) {
  if (typeof valor !== 'string') return null;
  return REGEX_SHA40.test(valor) ? valor.toLowerCase() : null;
}

function ehInteiroPositivo(valor) {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0;
}

function ehCadenciaValida(valor) {
  return (
    typeof valor === 'number' &&
    Number.isInteger(valor) &&
    valor >= CADENCIA_MIN_HORAS &&
    valor <= CADENCIA_MAX_HORAS
  );
}

function ehObjetoPlano(valor) {
  return Boolean(valor) && typeof valor === 'object' && !Array.isArray(valor);
}

// Comparação profunda normalizada: ordem de chaves irrelevante; ordem de itens em arrays relevante.
function saoProfundamenteIguais(a, b) {
  if (a === b) return true;
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!saoProfundamenteIguais(a[i], b[i])) return false;
    }
    return true;
  }

  if (typeof a === 'object') {
    const chavesA = Object.keys(a).filter((chave) => a[chave] !== undefined);
    const chavesB = Object.keys(b).filter((chave) => b[chave] !== undefined);
    if (chavesA.length !== chavesB.length) return false;
    for (const chave of chavesA) {
      if (!Object.prototype.hasOwnProperty.call(b, chave) || b[chave] === undefined) {
        return false;
      }
      if (!saoProfundamenteIguais(a[chave], b[chave])) return false;
    }
    return true;
  }

  return false;
}

function normalizarItemMergeParaDedupe(item) {
  const shaNormalizado = normalizarShaValido(item.headSha);
  return shaNormalizado !== null ? { ...item, headSha: shaNormalizado } : item;
}

function resolverCaminhoCanonico(caminho, io) {
  const absoluto = path.resolve(caminho);
  if (typeof io.realpath !== 'function') {
    return absoluto;
  }
  try {
    return path.resolve(io.realpath(caminho));
  } catch (erro) {
    if (erro && (erro.code === 'ENOENT' || erro.code === 'ENOTDIR')) {
      const partesPendentes = [];
      let atual = absoluto;
      while (true) {
        const pai = path.dirname(atual);
        if (pai === atual) return absoluto;
        partesPendentes.unshift(path.basename(atual));
        atual = pai;
        try {
          const realPai = path.resolve(io.realpath(atual));
          return path.resolve(realPai, ...partesPendentes);
        } catch (erroPai) {
          if (!erroPai || (erroPai.code !== 'ENOENT' && erroPai.code !== 'ENOTDIR')) {
            return absoluto;
          }
        }
      }
    }
    return absoluto;
  }
}

function validarEstruturaSnapshot(snapshot) {
  if (!ehObjetoPlano(snapshot)) {
    throw new Error('Snapshot inválido: esperado um objeto.');
  }
  if (!ehObjetoPlano(snapshot.filas)) {
    throw new Error('Snapshot inválido: "filas" deve ser um objeto.');
  }
  if (!Array.isArray(snapshot.filas.issues)) {
    throw new Error('Snapshot inválido: "filas.issues" deve ser um array.');
  }
  if (!Array.isArray(snapshot.filas.merges)) {
    throw new Error('Snapshot inválido: "filas.merges" deve ser um array.');
  }
  if (!Array.isArray(snapshot.issues)) {
    throw new Error('Snapshot inválido: "issues" deve ser um array.');
  }
  if (!Array.isArray(snapshot.prs)) {
    throw new Error('Snapshot inválido: "prs" deve ser um array.');
  }
  if (snapshot.completo !== undefined && typeof snapshot.completo !== 'boolean') {
    throw new Error('Snapshot inválido: "completo" deve ser booleano quando informado.');
  }

  for (const item of snapshot.filas.issues) {
    if (!ehObjetoPlano(item)) {
      throw new Error('Snapshot inválido: item de "filas.issues" deve ser um objeto.');
    }
    if (!ehInteiroPositivo(item.ref)) {
      throw new Error(`Snapshot inválido: ref inválida em "filas.issues": ${String(item.ref)}`);
    }
    if (typeof item.estado !== 'string' || !ESTADOS_FILA.has(item.estado)) {
      throw new Error(
        `Snapshot inválido: estado desconhecido em "filas.issues": ${String(item.estado)}`,
      );
    }
  }

  for (const item of snapshot.filas.merges) {
    if (!ehObjetoPlano(item)) {
      throw new Error('Snapshot inválido: item de "filas.merges" deve ser um objeto.');
    }
    if (!ehInteiroPositivo(item.ref)) {
      throw new Error(`Snapshot inválido: ref inválida em "filas.merges": ${String(item.ref)}`);
    }
    if (typeof item.estado !== 'string' || !ESTADOS_FILA.has(item.estado)) {
      throw new Error(
        `Snapshot inválido: estado desconhecido em "filas.merges": ${String(item.estado)}`,
      );
    }
    if (item.headSha !== undefined && item.headSha !== null && typeof item.headSha !== 'string') {
      throw new Error('Snapshot inválido: "headSha" em "filas.merges" deve ser string ou nulo.');
    }
  }

  const issuesPorNumero = new Map();
  for (const issue of snapshot.issues) {
    if (!ehObjetoPlano(issue)) {
      throw new Error('Snapshot inválido: item de "issues" deve ser um objeto.');
    }
    if (!ehInteiroPositivo(issue.number)) {
      throw new Error(`Snapshot inválido: number inválido em "issues": ${String(issue.number)}`);
    }
    const estado = typeof issue.state === 'string' ? issue.state.toLowerCase() : '';
    if (!ESTADOS_ISSUE.has(estado)) {
      throw new Error(`Snapshot inválido: state desconhecido em "issues": ${String(issue.state)}`);
    }
    if (issuesPorNumero.has(issue.number)) {
      throw new Error(
        `Snapshot inválido: número de issue duplicado em "issues": #${issue.number}.`,
      );
    }
    issuesPorNumero.set(issue.number, { number: issue.number, state: estado });
  }

  const prsPorNumero = new Map();
  for (const pr of snapshot.prs) {
    if (!ehObjetoPlano(pr)) {
      throw new Error('Snapshot inválido: item de "prs" deve ser um objeto.');
    }
    if (!ehInteiroPositivo(pr.number)) {
      throw new Error(`Snapshot inválido: number inválido em "prs": ${String(pr.number)}`);
    }
    const estado = typeof pr.state === 'string' ? pr.state.toLowerCase() : '';
    if (!ESTADOS_PR.has(estado)) {
      throw new Error(`Snapshot inválido: state desconhecido em "prs": ${String(pr.state)}`);
    }
    if (pr.headSha !== undefined && pr.headSha !== null && typeof pr.headSha !== 'string') {
      throw new Error('Snapshot inválido: "headSha" em "prs" deve ser string ou nulo.');
    }
    if (prsPorNumero.has(pr.number)) {
      throw new Error(`Snapshot inválido: número de PR duplicado em "prs": #${pr.number}.`);
    }
    prsPorNumero.set(pr.number, {
      number: pr.number,
      state: estado,
      headSha: pr.headSha ?? null,
    });
  }

  return { issuesPorNumero, prsPorNumero };
}

export function parsePadrao(markdown) {
  if (typeof markdown !== 'string') {
    throw new TypeError('markdown deve ser uma string.');
  }

  const normalizado = markdown.replace(/\r\n?/g, '\n');

  const matchesReavaliacao = [
    ...normalizado.matchAll(/^\s*(?:\*\*)?Reavalia[cç][aã]o(?:\*\*)?\s*:\s*(.*)$/gim),
  ];
  const contagemReavaliacao = matchesReavaliacao.length;
  const reavaliacaoRaw = matchesReavaliacao[0] ? matchesReavaliacao[0][1].trim() : '';
  const reavaliacao = reavaliacaoRaw || null;

  const matchesCadencia = [
    ...normalizado.matchAll(
      /^\s*(?:\*\*)?Cad[eê]ncia de reconcilia[cç][aã]o\s*\(horas\)(?:\*\*)?\s*:\s*(.*)$/gim,
    ),
  ];
  const contagemCadencia = matchesCadencia.length;
  let cadenciaHoras = null;
  if (matchesCadencia[0]) {
    const cadenciaRaw = matchesCadencia[0][1].trim();
    if (cadenciaRaw !== '') {
      // Mantém NaN para valor não numérico, diferenciando cadência inválida de ausente.
      cadenciaHoras = /^[+-]?\d+(?:\.\d+)?$/.test(cadenciaRaw) ? Number(cadenciaRaw) : Number.NaN;
    }
  }

  const linhas = normalizado.split('\n');
  let emReleituraValida = false;
  let temReleitura = false;
  let contagemSecaoReleitura = 0;
  for (const linha of linhas) {
    const aparada = linha.trim();
    if (REGEX_SECAO_RELEITURA_GERAL.test(aparada)) {
      contagemSecaoReleitura += 1;
      emReleituraValida = REGEX_SECAO_RELEITURA_EXATA.test(aparada);
      continue;
    }
    if (emReleituraValida && /^#{1,2}\s+/.test(aparada)) {
      emReleituraValida = false;
    }
    if (emReleituraValida && REGEX_ITEM_RELEITURA_RELER.test(linha)) {
      temReleitura = true;
    }
  }

  const passos = [];
  const passosMalformados = [];
  let emProximosPassos = false;
  let contagemSecaoProximosPassos = 0;

  for (const linha of linhas) {
    const aparada = linha.trim();
    if (REGEX_SECAO_PROXIMOS_PASSOS.test(aparada)) {
      contagemSecaoProximosPassos += 1;
      emProximosPassos = true;
      continue;
    }
    // Encerra a seção atual ao encontrar outra seção de nível 1 ou 2, sem impedir coleta de seções duplicadas adiante.
    if (emProximosPassos && /^#{1,2}\s+/.test(aparada)) {
      emProximosPassos = false;
      continue;
    }
    if (!emProximosPassos) continue;

    const matchItem = /^\s*-\s+\[([ xX])\]\s+(\S.*)$/.exec(linha);
    if (!matchItem) {
      if (/^\s*(?:(?:[-*+]|\d+[.)])(?:\s|\[|$)|\[[ xX]?\](?:\s|$))/.test(linha)) {
        passosMalformados.push(aparada);
      }
      continue;
    }

    const concluido = matchItem[1].toLowerCase() === 'x';
    const conteudo = matchItem[2].trim();
    const segmentos = conteudo.split(/\s*(?:—|–|--)\s*|\s+-\s+(?=(?:dono|prazo)\s*:)/i);

    const partesTexto = [];
    let dono = null;
    let prazo = null;
    let contagemDonoSeg = 0;
    let contagemPrazoSeg = 0;

    for (const segmento of segmentos) {
      if (/^dono\s*:/i.test(segmento)) {
        contagemDonoSeg += 1;
        const valor = segmento.replace(/^dono\s*:/i, '').trim();
        dono = valor || null;
      } else if (/^prazo\s*:/i.test(segmento)) {
        contagemPrazoSeg += 1;
        const valor = segmento.replace(/^prazo\s*:/i, '').trim();
        prazo = valor || null;
      } else if (segmento.trim()) {
        partesTexto.push(segmento.trim());
      }
    }

    const matchesDonoInline = conteudo.match(/(?:^|[\s,;—–-])dono\s*:/gi)?.length ?? 0;
    const matchesPrazoInline = conteudo.match(/(?:^|[\s,;—–-])prazo\s*:/gi)?.length ?? 0;
    const contagemDono = Math.max(contagemDonoSeg, matchesDonoInline);
    const contagemPrazo = Math.max(contagemPrazoSeg, matchesPrazoInline);

    passos.push({
      texto: partesTexto.join(' — '),
      dono,
      prazo,
      concluido,
      contagemDono,
      contagemPrazo,
    });
  }

  return {
    reavaliacao,
    cadenciaHoras,
    temReleitura,
    passos,
    passosMalformados,
    contagemReavaliacao,
    contagemCadencia,
    contagemSecaoReleitura,
    contagemSecaoProximosPassos,
  };
}

export function validarPadrao(entrada, { hoje } = {}) {
  const hojeIso = resolverHojeIso(hoje);
  const dados = typeof entrada === 'string' ? parsePadrao(entrada) : entrada;

  if (!ehObjetoPlano(dados)) {
    throw new TypeError('entrada deve ser markdown (string) ou objeto retornado por parsePadrao.');
  }

  const problemas = [];
  const registrar = (codigo, detalhe) => {
    problemas.push({ codigo, detalhe });
  };

  if ((dados.contagemReavaliacao ?? 0) > 1) {
    registrar(
      'campo-cabecalho-duplicado',
      `Campo "Reavaliação" declarado ${dados.contagemReavaliacao} vezes no documento; informe apenas uma linha.`,
    );
  }

  if (
    dados.reavaliacao === null ||
    dados.reavaliacao === undefined ||
    (typeof dados.reavaliacao === 'string' && !dados.reavaliacao.trim())
  ) {
    registrar('reavaliacao-ausente', 'Campo "Reavaliação" ausente no documento.');
  } else {
    const reavaliacaoIso = parseDataIso(dados.reavaliacao);
    if (!reavaliacaoIso) {
      registrar(
        'reavaliacao-invalida',
        `Data de reavaliação inválida (esperado AAAA-MM-DD real): "${String(dados.reavaliacao)}".`,
      );
    } else if (reavaliacaoIso < hojeIso) {
      registrar(
        'reavaliacao-vencida',
        `Reavaliação vencida em ${reavaliacaoIso} (referência: ${hojeIso}).`,
      );
    }
  }

  if ((dados.contagemCadencia ?? 0) > 1) {
    registrar(
      'campo-cabecalho-duplicado',
      `Campo "Cadência de reconciliação (horas)" declarado ${dados.contagemCadencia} vezes no documento; informe apenas uma linha.`,
    );
  }

  if (
    dados.cadenciaHoras === null ||
    dados.cadenciaHoras === undefined ||
    dados.cadenciaHoras === ''
  ) {
    registrar('cadencia-ausente', 'Campo "Cadência de reconciliação (horas)" ausente.');
  } else if (!ehCadenciaValida(dados.cadenciaHoras)) {
    registrar(
      'cadencia-invalida',
      `Cadência inválida (${String(dados.cadenciaHoras)}); informe inteiro entre ${CADENCIA_MIN_HORAS} e ${CADENCIA_MAX_HORAS} horas.`,
    );
  }

  if ((dados.contagemSecaoReleitura ?? 0) > 1) {
    registrar(
      'secao-duplicada',
      `Seção "## Releitura..." duplicada no documento (${dados.contagemSecaoReleitura} ocorrências).`,
    );
  }

  if (!dados.temReleitura) {
    registrar(
      'releitura-ausente',
      'Seção "## Releitura obrigatória no início de ciclo" ausente ou sem item de checklist (- [ ] / - [x]) contendo "reler".',
    );
  }

  if ((dados.contagemSecaoProximosPassos ?? 0) > 1) {
    registrar(
      'secao-duplicada',
      `Seção "## Próximos passos" duplicada no documento (${dados.contagemSecaoProximosPassos} ocorrências).`,
    );
  }

  if (Array.isArray(dados.passosMalformados)) {
    for (const linhaMalformada of dados.passosMalformados) {
      registrar(
        'passo-malformado',
        `Linha de lista malformada em "## Próximos passos" (use "- [ ]" ou "- [x]"): "${String(linhaMalformada)}".`,
      );
    }
  }

  if (!Array.isArray(dados.passos) || dados.passos.length === 0) {
    registrar('passos-ausentes', 'Nenhum item encontrado na seção "## Próximos passos".');
  } else {
    dados.passos.forEach((passo, indice) => {
      const rotulo = passo?.texto ? `Passo #${indice + 1} ("${passo.texto}")` : `Passo #${indice + 1}`;

      if (!passo?.texto || typeof passo.texto !== 'string' || !passo.texto.trim()) {
        registrar(
          'passo-sem-texto',
          `${rotulo} não possui texto/descrição de ação (contém apenas metadados).`,
        );
      }

      if ((passo?.contagemDono ?? 0) > 1 || passo?.donoRepetido === true) {
        registrar(
          'passo-campo-repetido',
          `${rotulo} declara o campo "dono:" mais de uma vez; cada passo deve ter exatamente um dono.`,
        );
      }

      if ((passo?.contagemPrazo ?? 0) > 1 || passo?.prazoRepetido === true) {
        registrar(
          'passo-campo-repetido',
          `${rotulo} declara o campo "prazo:" mais de uma vez; cada passo deve ter exatamente um prazo.`,
        );
      }

      if (!passo?.dono || typeof passo.dono !== 'string' || !passo.dono.trim()) {
        registrar('passo-sem-dono', `${rotulo} não possui dono definido.`);
      } else {
        const donoLimpo = passo.dono.trim();
        const donoNormalizado = donoLimpo.replace(/\s+/g, ' ').toLowerCase();
        if (DONOS_PLACEHOLDER.has(donoNormalizado)) {
          registrar(
            'passo-sem-dono',
            `${rotulo} possui dono genérico/placeholder ("${donoLimpo}"); informe um único responsável nomeado.`,
          );
        } else if (REGEX_DONO_MULTIPLO.test(donoLimpo)) {
          registrar(
            'passo-dono-multiplo',
            `${rotulo} define múltiplos donos ("${donoLimpo}"); cada passo exige dono único.`,
          );
        }
      }

      if (!passo?.prazo || typeof passo.prazo !== 'string' || !passo.prazo.trim()) {
        registrar('passo-sem-prazo', `${rotulo} não possui prazo definido.`);
      } else {
        const prazoIso = parseDataIso(passo.prazo);
        if (!prazoIso) {
          registrar(
            'passo-prazo-invalido',
            `${rotulo} possui prazo inválido (esperado AAAA-MM-DD real): "${String(passo.prazo)}".`,
          );
        } else if (prazoIso < hojeIso && !passo.concluido) {
          registrar(
            'passo-vencido',
            `${rotulo} venceu em ${prazoIso} (referência: ${hojeIso}).`,
          );
        }
      }
    });
  }

  return {
    ok: problemas.length === 0,
    problemas,
  };
}

function resolverCadenciaDetalhada(snapshot, markdown) {
  let cadenciaSnapshot = null;
  if (
    ehObjetoPlano(snapshot) &&
    snapshot.cadenciaHoras !== undefined &&
    snapshot.cadenciaHoras !== null
  ) {
    if (!ehCadenciaValida(snapshot.cadenciaHoras)) {
      throw new Error(
        `Snapshot inválido: "cadenciaHoras" deve ser inteiro entre ${CADENCIA_MIN_HORAS} e ${CADENCIA_MAX_HORAS}.`,
      );
    }
    cadenciaSnapshot = snapshot.cadenciaHoras;
  }

  let cadenciaDocumento = null;
  if (markdown !== undefined && markdown !== null) {
    const dados = typeof markdown === 'string' ? parsePadrao(markdown) : markdown;
    if (!ehObjetoPlano(dados)) {
      throw new TypeError('markdown deve ser uma string ou objeto retornado por parsePadrao.');
    }
    if ((dados.contagemReavaliacao ?? 0) > 1) {
      throw new Error(
        `Campo "Reavaliação" duplicado no padrão operacional (${dados.contagemReavaliacao} ocorrências).`,
      );
    }
    if ((dados.contagemCadencia ?? 0) > 1) {
      throw new Error(
        `Campo "Cadência de reconciliação (horas)" duplicado no padrão operacional (${dados.contagemCadencia} ocorrências).`,
      );
    }
    if (
      dados.cadenciaHoras === undefined ||
      dados.cadenciaHoras === null ||
      dados.cadenciaHoras === ''
    ) {
      throw new Error(
        'Cadência ausente no padrão operacional; campo "Cadência de reconciliação (horas)" é obrigatório.',
      );
    }
    if (!ehCadenciaValida(dados.cadenciaHoras)) {
      throw new Error(
        `Cadência inválida no padrão operacional (${String(dados.cadenciaHoras)}); informe inteiro entre ${CADENCIA_MIN_HORAS} e ${CADENCIA_MAX_HORAS}.`,
      );
    }
    cadenciaDocumento = dados.cadenciaHoras;
  }

  if (cadenciaDocumento !== null) {
    if (cadenciaSnapshot !== null) {
      if (cadenciaSnapshot > cadenciaDocumento) {
        return {
          cadenciaHoras: cadenciaDocumento,
          cadenciaOrigem: 'documento-teto',
          cadenciaLimiteDocumental: cadenciaDocumento,
        };
      }
      if (cadenciaSnapshot < cadenciaDocumento) {
        return {
          cadenciaHoras: cadenciaSnapshot,
          cadenciaOrigem: 'snapshot',
          cadenciaLimiteDocumental: cadenciaDocumento,
        };
      }
      return {
        cadenciaHoras: cadenciaDocumento,
        cadenciaOrigem: 'documento',
        cadenciaLimiteDocumental: cadenciaDocumento,
      };
    }
    return {
      cadenciaHoras: cadenciaDocumento,
      cadenciaOrigem: 'documento',
      cadenciaLimiteDocumental: cadenciaDocumento,
    };
  }

  if (cadenciaSnapshot !== null) {
    return {
      cadenciaHoras: cadenciaSnapshot,
      cadenciaOrigem: 'snapshot',
      cadenciaLimiteDocumental: null,
    };
  }

  return {
    cadenciaHoras: CADENCIA_PADRAO_HORAS,
    cadenciaOrigem: 'padrao-constante',
    cadenciaLimiteDocumental: null,
  };
}

export function resolverCadencia(snapshot, markdown) {
  return resolverCadenciaDetalhada(snapshot, markdown).cadenciaHoras;
}

export function reconciliar(snapshot, { padrao } = {}) {
  const { issuesPorNumero, prsPorNumero } = validarEstruturaSnapshot(snapshot);

  const { cadenciaHoras, cadenciaOrigem, cadenciaLimiteDocumental } = resolverCadenciaDetalhada(
    snapshot,
    padrao,
  );
  const snapshotCompleto = snapshot.completo === true;

  const agoraMs = snapshot.agora === undefined ? Date.now() : parseInstanteMs(snapshot.agora);
  if (agoraMs === null) {
    throw new Error(`Snapshot inválido: "agora" inválido (${String(snapshot.agora)}).`);
  }
  const geradoEm = new Date(agoraMs).toISOString();

  const divergencias = [];
  const registrar = (codigo, severidade, ref, detalhe, correcao) => {
    divergencias.push({ codigo, severidade, ref, detalhe, correcao });
  };

  let devida = false;
  if (
    snapshot.ultimaReconciliacaoEm === undefined ||
    snapshot.ultimaReconciliacaoEm === null ||
    snapshot.ultimaReconciliacaoEm === ''
  ) {
    devida = true;
    registrar(
      'reconciliacao-atrasada',
      'erro',
      null,
      'Primeira reconciliação: não há registro de reconciliação anterior.',
      'Executar reconciliação e registrar timestamp da última execução.',
    );
  } else {
    const ultimaMs = parseInstanteMs(snapshot.ultimaReconciliacaoEm);
    if (ultimaMs === null) {
      devida = true;
      registrar(
        'reconciliacao-atrasada',
        'erro',
        null,
        `Timestamp de última reconciliação inválido ("${String(snapshot.ultimaReconciliacaoEm)}"); reconciliação exigida.`,
        'Executar reconciliação e gravar timestamp ISO válido.',
      );
    } else if (ultimaMs > agoraMs) {
      devida = true;
      registrar(
        'reconciliacao-atrasada',
        'erro',
        null,
        `Registro futuro impossível: última reconciliação (${new Date(ultimaMs).toISOString()}) é posterior a agora (${geradoEm}).`,
        'Executar reconciliação e corrigir ultimaReconciliacaoEm com timestamp válido.',
      );
    } else {
      const limiteMs = ultimaMs + cadenciaHoras * MS_POR_HORA;
      if (agoraMs > limiteMs) {
        devida = true;
        const horas = ((agoraMs - ultimaMs) / MS_POR_HORA).toFixed(1);
        registrar(
          'reconciliacao-atrasada',
          'erro',
          null,
          `Reconciliação vencida: decorreram ${horas}h desde a última execução (cadência: ${cadenciaHoras}h).`,
          'Executar reconciliação periódica e atualizar ultimaReconciliacaoEm.',
        );
      } else if (agoraMs === limiteMs) {
        devida = true;
      }
    }
  }

  const contagemIssuesAtivas = new Map();
  const todasRefsIssues = new Set();

  for (const item of snapshot.filas.issues) {
    todasRefsIssues.add(item.ref);
    if (item.estado === 'concluida') continue;

    const contagem = (contagemIssuesAtivas.get(item.ref) ?? 0) + 1;
    contagemIssuesAtivas.set(item.ref, contagem);

    if (contagem === 1) {
      const issue = issuesPorNumero.get(item.ref);
      if (!issue) {
        if (snapshotCompleto) {
          registrar(
            'fila-issue-inexistente',
            'erro',
            item.ref,
            `Issue #${item.ref} está ativa na fila (${item.estado}), mas não existe no estado real (snapshot completo).`,
            'Remover item ativo da fila de issues via corrigirFilas.',
          );
        } else {
          registrar(
            'fila-issue-inexistente',
            'erro',
            item.ref,
            `Issue #${item.ref} está ativa na fila (${item.estado}), mas não consta no snapshot (completude não comprovada: snapshot.completo !== true).`,
            'Não corrigir automaticamente: confirmar com snapshot completo (completo: true, paginação esgotada) antes de remover da fila.',
          );
        }
      } else if (issue.state === 'closed') {
        registrar(
          'fila-issue-fechada-ativa',
          'erro',
          item.ref,
          `Issue #${item.ref} está fechada, mas permanece ativa na fila (${item.estado}).`,
          'Remover item ativo da fila de issues via corrigirFilas.',
        );
      }
    }
  }

  for (const [ref, qtd] of contagemIssuesAtivas.entries()) {
    if (qtd >= 2) {
      registrar(
        'fila-duplicada',
        'erro',
        ref,
        `Issue #${ref} aparece ${qtd} vezes ativa na fila de issues.`,
        'Remover duplicatas ativas via corrigirFilas somente quando todas as ocorrências forem profundamente iguais em todos os campos; caso contrário, fazer triagem manual.',
      );
    }
  }

  const contagemMergesAtivos = new Map();
  const todasRefsMerges = new Set();

  for (const item of snapshot.filas.merges) {
    todasRefsMerges.add(item.ref);
    if (item.estado === 'concluida') continue;

    const contagem = (contagemMergesAtivos.get(item.ref) ?? 0) + 1;
    contagemMergesAtivos.set(item.ref, contagem);

    const pr = prsPorNumero.get(item.ref);
    if (contagem === 1) {
      if (!pr) {
        if (snapshotCompleto) {
          registrar(
            'fila-merge-inexistente',
            'erro',
            item.ref,
            `PR #${item.ref} está ativo na fila de merges (${item.estado}), mas não existe no estado real (snapshot completo).`,
            'Remover item ativo da fila de merges via corrigirFilas.',
          );
        } else {
          registrar(
            'fila-merge-inexistente',
            'erro',
            item.ref,
            `PR #${item.ref} está ativo na fila de merges (${item.estado}), mas não consta no snapshot (completude não comprovada: snapshot.completo !== true).`,
            'Não corrigir automaticamente: confirmar com snapshot completo (completo: true, paginação esgotada) antes de remover da fila.',
          );
        }
      } else if (pr.state === 'closed' || pr.state === 'merged') {
        registrar(
          'fila-merge-fechado-ativo',
          'erro',
          item.ref,
          `PR #${item.ref} está ${pr.state}, mas permanece ativo na fila de merges (${item.estado}).`,
          'Remover item ativo da fila de merges via corrigirFilas.',
        );
      }
    }

    if (pr && pr.state === 'open') {
      const shaFilaValido = normalizarShaValido(item.headSha);
      const shaPrValido = normalizarShaValido(pr.headSha);

      if (!shaFilaValido || !shaPrValido) {
        const lados = [];
        if (!shaFilaValido) lados.push(`fila (${String(item.headSha ?? 'ausente')})`);
        if (!shaPrValido) lados.push(`PR (${String(pr.headSha ?? 'ausente')})`);
        registrar(
          'fila-merge-head-invalido',
          'erro',
          item.ref,
          `PR #${item.ref} possui headSha ausente ou inválido (esperado hex de 40 caracteres) em: ${lados.join(' e ')}.`,
          'Não corrigir automaticamente: informar headSha completo (40 caracteres hex) válido na fila e no PR antes de prosseguir.',
        );
      } else if (shaFilaValido !== shaPrValido) {
        registrar(
          'fila-merge-head-divergente',
          'erro',
          item.ref,
          `PR #${item.ref} mudou de headSha (fila: ${item.headSha}, PR atual: ${pr.headSha}).`,
          'Não corrigir automaticamente: re-revisar no head atual e atualizar a fila após nova aprovação.',
        );
      }
    }
  }

  for (const [ref, qtd] of contagemMergesAtivos.entries()) {
    if (qtd >= 2) {
      registrar(
        'fila-duplicada',
        'erro',
        ref,
        `PR #${ref} aparece ${qtd} vezes ativo na fila de merges.`,
        'Remover duplicatas ativas via corrigirFilas somente quando todas as ocorrências forem profundamente iguais em todos os campos e tiverem headSha válido idêntico ao do PR; caso contrário, fazer triagem manual.',
      );
    }
  }

  for (const issue of issuesPorNumero.values()) {
    if (issue.state === 'open') {
      if (!todasRefsIssues.has(issue.number)) {
        registrar(
          'issue-aberta-fora-da-fila',
          'info',
          issue.number,
          `Issue #${issue.number} está aberta, mas não consta na fila de issues.`,
          'Avaliar triagem e enfileirar caso pertença ao ciclo atual.',
        );
      } else if (!contagemIssuesAtivas.has(issue.number)) {
        registrar(
          'fila-concluida-reaberta',
          'erro',
          issue.number,
          `Issue #${issue.number} está aberta, mas consta na fila de issues apenas como concluida (possível reabertura).`,
          'Não corrigir automaticamente: confirmar reabertura da issue e re-enfileirar explicitamente.',
        );
      }
    }
  }

  for (const pr of prsPorNumero.values()) {
    if (pr.state === 'open') {
      if (!todasRefsMerges.has(pr.number)) {
        registrar(
          'pr-aberto-fora-da-fila',
          'info',
          pr.number,
          `PR #${pr.number} está aberto, mas não consta na fila de merges.`,
          'Avaliar inclusão na fila de merges após revisão cruzada.',
        );
      } else if (!contagemMergesAtivos.has(pr.number)) {
        registrar(
          'fila-concluida-reaberta',
          'erro',
          pr.number,
          `PR #${pr.number} está aberto, mas consta na fila de merges apenas como concluida (possível reabertura).`,
          'Não corrigir automaticamente: confirmar reabertura do PR e re-enfileirar após conferir o head atual.',
        );
      }
    }
  }

  let erros = 0;
  let infos = 0;
  const porCodigo = {};

  for (const div of divergencias) {
    if (div.severidade === 'erro') erros += 1;
    else infos += 1;
    porCodigo[div.codigo] = (porCodigo[div.codigo] ?? 0) + 1;
  }

  const okAntes = erros === 0;

  return {
    geradoEm,
    cadenciaHoras,
    cadenciaOrigem,
    cadenciaLimiteDocumental,
    snapshotCompleto,
    devida,
    // Mantido igual a okAntes por compatibilidade com consumidores anteriores.
    ok: okAntes,
    okAntes,
    divergencias,
    resumo: {
      total: divergencias.length,
      erros,
      infos,
      porCodigo,
    },
  };
}

export function corrigirFilas(snapshot) {
  const { issuesPorNumero, prsPorNumero } = validarEstruturaSnapshot(snapshot);
  const snapshotCompleto = snapshot.completo === true;

  const issuesAtivasPorRef = new Map();
  for (const item of snapshot.filas.issues) {
    if (item.estado === 'concluida') continue;
    const issue = issuesPorNumero.get(item.ref);
    if (!issue || issue.state !== 'open') continue;
    const lista = issuesAtivasPorRef.get(item.ref) ?? [];
    lista.push(item);
    issuesAtivasPorRef.set(item.ref, lista);
  }

  const refsIssueDeduplicaveis = new Set();
  for (const [ref, itens] of issuesAtivasPorRef.entries()) {
    if (itens.length < 2) continue;
    const itemBase = itens[0];
    if (itens.every((item) => saoProfundamenteIguais(item, itemBase))) {
      refsIssueDeduplicaveis.add(ref);
    }
  }

  const corrigidas = [];
  const issuesCorrigidas = [];
  const issuesAtivasVistas = new Set();

  for (const item of snapshot.filas.issues) {
    if (item.estado === 'concluida') {
      issuesCorrigidas.push({ ...item });
      continue;
    }

    const issue = issuesPorNumero.get(item.ref);
    if (!issue) {
      if (snapshotCompleto) {
        corrigidas.push({
          codigo: 'fila-issue-inexistente',
          fila: 'issues',
          ref: item.ref,
          acao: 'removido-item-inexistente',
        });
        continue;
      }
      // Sem snapshot.completo === true, preserva o item para triagem manual.
      issuesCorrigidas.push({ ...item });
      continue;
    }

    if (issue.state === 'closed') {
      corrigidas.push({
        codigo: 'fila-issue-fechada-ativa',
        fila: 'issues',
        ref: item.ref,
        acao: 'removido-item-fechado',
      });
      continue;
    }

    if (issuesAtivasVistas.has(item.ref)) {
      if (refsIssueDeduplicaveis.has(item.ref)) {
        corrigidas.push({
          codigo: 'fila-duplicada',
          fila: 'issues',
          ref: item.ref,
          acao: 'removida-duplicata-ativa',
        });
        continue;
      }
      // Duplicata com estados conflitantes é preservada para triagem manual.
      issuesCorrigidas.push({ ...item });
      continue;
    }

    issuesAtivasVistas.add(item.ref);
    issuesCorrigidas.push({ ...item });
  }

  const mergesAtivosPorRef = new Map();
  for (const item of snapshot.filas.merges) {
    if (item.estado === 'concluida') continue;
    const pr = prsPorNumero.get(item.ref);
    if (!pr || pr.state !== 'open') continue;
    const lista = mergesAtivosPorRef.get(item.ref) ?? [];
    lista.push(item);
    mergesAtivosPorRef.set(item.ref, lista);
  }

  const refsMergeDeduplicaveis = new Set();
  for (const [ref, itens] of mergesAtivosPorRef.entries()) {
    if (itens.length < 2) continue;
    const pr = prsPorNumero.get(ref);
    const shaPrValido = normalizarShaValido(pr.headSha);
    if (!shaPrValido) continue;

    const todosIguaisAoPr = itens.every((item) => {
      const shaItemValido = normalizarShaValido(item.headSha);
      return shaItemValido !== null && shaItemValido === shaPrValido;
    });
    if (!todosIguaisAoPr) continue;

    const itemBase = normalizarItemMergeParaDedupe(itens[0]);
    if (itens.every((item) => saoProfundamenteIguais(normalizarItemMergeParaDedupe(item), itemBase))) {
      refsMergeDeduplicaveis.add(ref);
    }
  }

  const mergesCorrigidos = [];
  const mergesAtivosVistos = new Set();

  for (const item of snapshot.filas.merges) {
    if (item.estado === 'concluida') {
      mergesCorrigidos.push({ ...item });
      continue;
    }

    const pr = prsPorNumero.get(item.ref);
    if (!pr) {
      if (snapshotCompleto) {
        corrigidas.push({
          codigo: 'fila-merge-inexistente',
          fila: 'merges',
          ref: item.ref,
          acao: 'removido-item-inexistente',
        });
        continue;
      }
      // Sem snapshot.completo === true, preserva o item para triagem manual.
      mergesCorrigidos.push({ ...item });
      continue;
    }

    if (pr.state === 'closed' || pr.state === 'merged') {
      corrigidas.push({
        codigo: 'fila-merge-fechado-ativo',
        fila: 'merges',
        ref: item.ref,
        acao: 'removido-item-fechado',
      });
      continue;
    }

    if (mergesAtivosVistos.has(item.ref)) {
      if (refsMergeDeduplicaveis.has(item.ref)) {
        corrigidas.push({
          codigo: 'fila-duplicada',
          fila: 'merges',
          ref: item.ref,
          acao: 'removida-duplicata-ativa',
        });
        continue;
      }
      // Duplicata com estados ou headSha conflitantes/inválidos é preservada para triagem manual.
      mergesCorrigidos.push({ ...item });
      continue;
    }

    // Head divergente ou inválido é mantido intacto de propósito porque exige validação manual.
    mergesAtivosVistos.add(item.ref);
    mergesCorrigidos.push({ ...item });
  }

  return {
    filas: {
      issues: issuesCorrigidas,
      merges: mergesCorrigidos,
    },
    corrigidas,
  };
}

const CODIGOS_CURADOS_PELA_RECONCILIACAO = new Set(['reconciliacao-atrasada']);

export function filtrarPendenciasBloqueantes(divergencias) {
  if (!Array.isArray(divergencias)) return [];
  return divergencias.filter(
    (div) => div?.severidade === 'erro' && !CODIGOS_CURADOS_PELA_RECONCILIACAO.has(div.codigo),
  );
}

/**
 * Executa reconciliação e calcula correções seguras de forma pura (sem I/O).
 * A opção `aplicar` (ou alias `marcarComoAplicadas`) apenas marca o relatório retornado como
 * aplicado; a persistência real em disco é responsabilidade exclusiva da CLI após gravar com sucesso.
 */
export function reconciliarECorrigir(snapshot, opcoes = {}) {
  const { padrao, aplicar, marcarComoAplicadas } = opcoes;
  const correcoesAplicadas = Boolean(marcarComoAplicadas ?? aplicar ?? false);

  const relatorio = reconciliar(snapshot, { padrao });
  const { filas: filasResultantes, corrigidas } = corrigirFilas(snapshot);
  const relatorioPos = reconciliar(
    {
      ...snapshot,
      filas: filasResultantes,
      agora: relatorio.geradoEm,
    },
    { padrao },
  );
  // Executar a reconciliação cura a própria reconciliacao-atrasada; só outras divergências erro bloqueiam.
  const pendenciasProjetadas = filtrarPendenciasBloqueantes(relatorioPos.divergencias);
  const pendenciasReais = filtrarPendenciasBloqueantes(relatorio.divergencias);
  const okAntes = relatorio.ok;
  const okProjetado = pendenciasProjetadas.length === 0;
  // Sem aplicar, correções apenas propostas permanecem como pendências bloqueantes do estado real.
  const pendencias =
    correcoesAplicadas || corrigidas.length === 0 ? pendenciasProjetadas : pendenciasReais;
  const okDepois = pendencias.length === 0 && (correcoesAplicadas || corrigidas.length === 0);
  const corrigidasMarcadas = corrigidas.map((item) => ({
    ...item,
    aplicada: correcoesAplicadas,
  }));
  const relatorioCompleto = {
    ...relatorio,
    ok: okAntes,
    okAntes,
    okDepois,
    okProjetado,
    correcoesAplicadas,
  };

  return {
    relatorio: relatorioCompleto,
    ok: okAntes,
    okAntes,
    okDepois,
    okProjetado,
    correcoesAplicadas,
    corrigidas: corrigidasMarcadas,
    filasResultantes,
    pendencias,
  };
}

export function formatarRelatorio(entrada, opcoes = {}) {
  const ehCombinado =
    ehObjetoPlano(entrada) &&
    ehObjetoPlano(entrada.relatorio) &&
    ehObjetoPlano(entrada.relatorio.resumo);
  const relatorio = ehCombinado ? entrada.relatorio : entrada;

  if (!ehObjetoPlano(relatorio) || !ehObjetoPlano(relatorio.resumo)) {
    throw new TypeError('relatorio inválido: esperado objeto gerado por reconciliar().');
  }

  const corrigidas = ehCombinado
    ? entrada.corrigidas
    : Array.isArray(opcoes.corrigidas)
      ? opcoes.corrigidas
      : Array.isArray(relatorio.corrigidas)
        ? relatorio.corrigidas
        : null;

  const pendencias = ehCombinado
    ? entrada.pendencias
    : Array.isArray(opcoes.pendencias)
      ? opcoes.pendencias
      : Array.isArray(relatorio.pendencias)
        ? relatorio.pendencias
        : null;

  const okAntes = typeof relatorio.okAntes === 'boolean' ? relatorio.okAntes : relatorio.ok;
  const okDepois =
    ehCombinado && typeof entrada.okDepois === 'boolean'
      ? entrada.okDepois
      : typeof relatorio.okDepois === 'boolean'
        ? relatorio.okDepois
        : pendencias !== null
          ? pendencias.length === 0
          : null;
  const okProjetado =
    ehCombinado && typeof entrada.okProjetado === 'boolean'
      ? entrada.okProjetado
      : typeof relatorio.okProjetado === 'boolean'
        ? relatorio.okProjetado
        : null;

  const gravacoes = ehObjetoPlano(opcoes.gravacoes)
    ? opcoes.gravacoes
    : ehCombinado && ehObjetoPlano(entrada.gravacoes)
      ? entrada.gravacoes
      : ehObjetoPlano(relatorio.gravacoes)
        ? relatorio.gravacoes
        : null;

  const erroGravacao =
    typeof opcoes.erro === 'string' && opcoes.erro
      ? opcoes.erro
      : ehCombinado && typeof entrada.erro === 'string' && entrada.erro
        ? entrada.erro
        : typeof relatorio.erro === 'string' && relatorio.erro
          ? relatorio.erro
          : null;

  const correcoesAplicadas =
    ehCombinado && typeof entrada.correcoesAplicadas === 'boolean'
      ? entrada.correcoesAplicadas
      : typeof opcoes.aplicar === 'boolean'
        ? opcoes.aplicar
        : typeof relatorio.correcoesAplicadas === 'boolean'
          ? relatorio.correcoesAplicadas
          : Array.isArray(corrigidas) && corrigidas.length > 0
            ? corrigidas.every((item) => item?.aplicada === true)
            : false;

  const detalheCadencia = [];
  if (relatorio.cadenciaOrigem) {
    detalheCadencia.push(`origem: ${relatorio.cadenciaOrigem}`);
  }
  if (relatorio.cadenciaLimiteDocumental !== undefined && relatorio.cadenciaLimiteDocumental !== null) {
    detalheCadencia.push(`limite documental: ${relatorio.cadenciaLimiteDocumental}h`);
  }
  const linhaCadencia =
    detalheCadencia.length > 0
      ? `- Cadência (horas): ${relatorio.cadenciaHoras} (${detalheCadencia.join(', ')})`
      : `- Cadência (horas): ${relatorio.cadenciaHoras}`;

  const linhas = [
    '# Relatório de reconciliação MAMI',
    '',
    `- Gerado em: ${relatorio.geradoEm}`,
    linhaCadencia,
    `- Devida: ${relatorio.devida ? 'sim' : 'não'}`,
    `- OK inicial: ${okAntes ? 'sim' : 'não'}`,
  ];

  if (okDepois !== null) {
    const rotuloOkDepois = correcoesAplicadas
      ? 'OK final (após correções aplicadas)'
      : 'OK final (estado real)';
    linhas.push(`- ${rotuloOkDepois}: ${okDepois ? 'sim' : 'não'}`);
  }

  if (okProjetado !== null) {
    linhas.push(`- OK projetado (projeção após correções): ${okProjetado ? 'sim' : 'não'}`);
  }

  if (gravacoes !== null) {
    linhas.push(
      `- Gravações: filas=${gravacoes.filas ? 'sim' : 'não'}, estado=${gravacoes.estado ? 'sim' : 'não'}`,
    );
  }

  if (erroGravacao) {
    const statusGravacao =
      gravacoes?.filas && !gravacoes?.estado
        ? 'sucesso parcial (filas gravadas; falha ao gravar estado)'
        : 'falha';
    linhas.push(`- Status de gravação: ${statusGravacao}`);
    linhas.push(`- Erro de gravação: ${erroGravacao}`);
  }

  linhas.push(
    `- Contagens: total=${relatorio.resumo.total}, erros=${relatorio.resumo.erros}, infos=${relatorio.resumo.infos}`,
  );

  if (corrigidas !== null) {
    if (correcoesAplicadas) {
      linhas.push(`- Correções aplicadas: ${corrigidas.length}`);
    } else {
      linhas.push(`- Correções propostas (não aplicadas): ${corrigidas.length}`);
    }
  }
  if (pendencias !== null) {
    linhas.push(`- Pendências bloqueantes: ${pendencias.length}`);
  }

  linhas.push('', '## Divergências detectadas', '');

  if (!Array.isArray(relatorio.divergencias) || relatorio.divergencias.length === 0) {
    linhas.push('- Nenhuma divergência encontrada.');
  } else {
    for (const div of relatorio.divergencias) {
      const nivel = div.severidade === 'erro' ? 'ERRO' : 'INFO';
      const refTexto = div.ref === null || div.ref === undefined ? 'geral' : `#${div.ref}`;
      linhas.push(
        `- [${nivel}] \`${div.codigo}\` (ref: ${refTexto}): ${div.detalhe} — Correção: ${div.correcao}`,
      );
    }
  }

  if (corrigidas !== null) {
    if (correcoesAplicadas) {
      linhas.push('', '## Correções aplicadas', '');
      if (corrigidas.length === 0) {
        linhas.push('- Nenhuma correção automática aplicada.');
      } else {
        for (const item of corrigidas) {
          linhas.push(
            `- [APLICADA] \`${item.codigo}\` (fila: ${item.fila}, ref: #${item.ref}): ${item.acao}`,
          );
        }
      }
    } else {
      linhas.push('', '## Correções propostas (não aplicadas)', '');
      if (corrigidas.length === 0) {
        linhas.push('- Nenhuma correção automática proposta.');
      } else {
        for (const item of corrigidas) {
          linhas.push(
            `- [PROPOSTA] \`${item.codigo}\` (fila: ${item.fila}, ref: #${item.ref}): ${item.acao}`,
          );
        }
      }
    }
  }

  if (pendencias !== null) {
    linhas.push('', '## Pendências bloqueantes', '');
    if (pendencias.length === 0) {
      linhas.push('- Nenhuma pendência bloqueante.');
    } else {
      for (const pend of pendencias) {
        const refTexto = pend.ref === null || pend.ref === undefined ? 'geral' : `#${pend.ref}`;
        linhas.push(
          `- [PENDENTE] \`${pend.codigo}\` (ref: ${refTexto}): ${pend.detalhe} — Ação: ${pend.correcao}`,
        );
      }
    }
  }

  return linhas.join('\n');
}

function criarIoPadrao() {
  return {
    readFile: (caminho) => readFileSync(caminho, 'utf8'),
    writeFile: (caminho, conteudo) => {
      mkdirSync(path.dirname(caminho), { recursive: true });
      writeFileSync(caminho, conteudo, 'utf8');
    },
    realpath: (caminho) => realpathSync(caminho),
    stdout: (texto) => console.log(texto),
    stderr: (texto) => console.error(texto),
    agora: undefined,
  };
}

export function executarCli(args, ioOverrides = {}) {
  const io = { ...criarIoPadrao(), ...ioOverrides };
  const [comando, ...resto] = Array.isArray(args) ? args : [];

  if (comando === 'validar') {
    const alvo = resto[0] || CAMINHO_PADRAO_DEFAULT;
    try {
      const conteudo = io.readFile(alvo);
      const resultado = validarPadrao(
        conteudo,
        io.agora !== undefined ? { hoje: io.agora } : undefined,
      );
      io.stdout(JSON.stringify(resultado, null, 2));
      return resultado.ok ? 0 : 1;
    } catch (erro) {
      io.stderr(`Erro ao validar padrão (${alvo}): ${erro.message}`);
      return 1;
    }
  }

  if (comando === 'reconciliar') {
    const usoReconciliar =
      'Uso: padrao-operacional.mjs reconciliar <snapshot.json> [--padrao <caminho>] [--estado <caminho>] [--aplicar <caminho-filas.json>]';
    let caminhoSnapshot = null;
    let caminhoPadrao = null;
    let caminhoEstado = null;
    let caminhoAplicar = null;

    for (let i = 0; i < resto.length; i += 1) {
      const arg = resto[i];
      if (arg === '--padrao') {
        if (i + 1 >= resto.length || !resto[i + 1] || resto[i + 1].startsWith('--')) {
          io.stderr(usoReconciliar);
          return 2;
        }
        caminhoPadrao = resto[i + 1];
        i += 1;
      } else if (arg === '--estado') {
        if (i + 1 >= resto.length || !resto[i + 1] || resto[i + 1].startsWith('--')) {
          io.stderr(usoReconciliar);
          return 2;
        }
        caminhoEstado = resto[i + 1];
        i += 1;
      } else if (arg === '--aplicar') {
        if (i + 1 >= resto.length || !resto[i + 1] || resto[i + 1].startsWith('--')) {
          io.stderr(usoReconciliar);
          return 2;
        }
        caminhoAplicar = resto[i + 1];
        i += 1;
      } else if (arg.startsWith('--')) {
        io.stderr(`Opção desconhecida: "${arg}".`);
        return 2;
      } else if (!caminhoSnapshot) {
        caminhoSnapshot = arg;
      } else {
        io.stderr(`Argumento inesperado: "${arg}".`);
        return 2;
      }
    }

    if (!caminhoSnapshot) {
      io.stderr(usoReconciliar);
      return 2;
    }

    try {
      // A CLI sempre lê o padrão operacional; documento ilegível ou inválido falha sem fallback silencioso.
      const caminhoPadraoEfetivo = caminhoPadrao ?? CAMINHO_PADRAO_DEFAULT;

      // Antes de qualquer escrita, rejeita colisão de caminhos entre saídas (--aplicar, --estado) e entradas (snapshot, --padrao).
      const entradasCaminho = [
        {
          nome: 'snapshot',
          canonico: resolverCaminhoCanonico(caminhoSnapshot, io),
        },
        {
          nome: '--padrao',
          canonico: resolverCaminhoCanonico(caminhoPadraoEfetivo, io),
        },
      ];
      const saidasCaminho = [];
      if (caminhoAplicar) {
        saidasCaminho.push({
          nome: '--aplicar',
          canonico: resolverCaminhoCanonico(caminhoAplicar, io),
        });
      }
      if (caminhoEstado) {
        saidasCaminho.push({
          nome: '--estado',
          canonico: resolverCaminhoCanonico(caminhoEstado, io),
        });
      }
      if (
        saidasCaminho.length === 2 &&
        saidasCaminho[0].canonico === saidasCaminho[1].canonico
      ) {
        throw new Error(
          `Colisão de caminhos: --aplicar e --estado apontam para o mesmo arquivo (${saidasCaminho[0].canonico}).`,
        );
      }
      for (const saida of saidasCaminho) {
        for (const entrada of entradasCaminho) {
          if (saida.canonico === entrada.canonico) {
            throw new Error(
              `Colisão de caminhos: ${saida.nome} não pode apontar para o mesmo arquivo de ${entrada.nome} (${saida.canonico}).`,
            );
          }
        }
      }

      const snapshot = JSON.parse(io.readFile(caminhoSnapshot));
      const markdownPadrao = io.readFile(caminhoPadraoEfetivo);

      const agoraValidacao =
        ehObjetoPlano(snapshot) && snapshot.agora !== undefined ? snapshot.agora : io.agora;
      const validacaoPadrao = validarPadrao(
        markdownPadrao,
        agoraValidacao !== undefined ? { hoje: agoraValidacao } : undefined,
      );
      if (!validacaoPadrao.ok) {
        const resumoProblemas = validacaoPadrao.problemas
          .map((p) => `${p.codigo}: ${p.detalhe}`)
          .join('; ');
        throw new Error(`Padrão operacional inválido (${caminhoPadraoEfetivo}): ${resumoProblemas}`);
      }

      let estadoLido = null;
      if (caminhoEstado) {
        let conteudoEstado = null;
        try {
          conteudoEstado = io.readFile(caminhoEstado);
        } catch (erro) {
          if (erro && erro.code === 'ENOENT') {
            conteudoEstado = null;
          } else {
            throw erro;
          }
        }
        if (conteudoEstado !== null && conteudoEstado !== undefined) {
          const parsedEstado = JSON.parse(conteudoEstado);
          if (!ehObjetoPlano(parsedEstado)) {
            throw new Error(`Arquivo de estado inválido (${caminhoEstado}): esperado objeto JSON.`);
          }
          estadoLido = parsedEstado;
        }
      }

      let snapshotEfetivo = snapshot;
      if (ehObjetoPlano(snapshot)) {
        const ultimaEfetiva =
          snapshot.ultimaReconciliacaoEm === undefined && estadoLido
            ? estadoLido.ultimaReconciliacaoEm
            : snapshot.ultimaReconciliacaoEm;
        const agoraEfetivo =
          snapshot.agora === undefined && io.agora !== undefined ? io.agora : snapshot.agora;

        snapshotEfetivo = {
          ...snapshot,
          ...(ultimaEfetiva !== undefined ? { ultimaReconciliacaoEm: ultimaEfetiva } : {}),
          ...(agoraEfetivo !== undefined ? { agora: agoraEfetivo } : {}),
        };
      }

      let resultado = reconciliarECorrigir(snapshotEfetivo, {
        padrao: markdownPadrao,
        aplicar: false,
      });

      // Se --aplicar aponta para destino existente, exige igualdade profunda com as filas do snapshot antes de gravar.
      if (caminhoAplicar) {
        let conteudoDestino = null;
        try {
          conteudoDestino = io.readFile(caminhoAplicar);
        } catch (erro) {
          if (erro && erro.code === 'ENOENT') {
            conteudoDestino = null;
          } else {
            throw erro;
          }
        }
        if (conteudoDestino !== null && conteudoDestino !== undefined) {
          let parsedDestino;
          try {
            parsedDestino = JSON.parse(conteudoDestino);
          } catch (erroJson) {
            throw new Error(
              `Destino de --aplicar (${caminhoAplicar}) contém JSON inválido: ${erroJson.message}`,
            );
          }
          const filasEsperadas = {
            issues: snapshotEfetivo.filas.issues,
            merges: snapshotEfetivo.filas.merges,
          };
          if (!saoProfundamenteIguais(parsedDestino, filasEsperadas)) {
            throw new Error(
              `Destino de --aplicar (${caminhoAplicar}) diverge das filas do snapshot; recusa sobrescrever sem novo snapshot.`,
            );
          }
        }
      }

      const gravacoes = { filas: false, estado: false };
      let erroGravacao = null;

      if (caminhoAplicar) {
        try {
          io.writeFile(
            caminhoAplicar,
            `${JSON.stringify(resultado.filasResultantes, null, 2)}\n`,
          );
          gravacoes.filas = true;
          resultado = reconciliarECorrigir(
            { ...snapshotEfetivo, agora: resultado.relatorio.geradoEm },
            {
              padrao: markdownPadrao,
              aplicar: true,
            },
          );
        } catch (erro) {
          erroGravacao = `Falha ao gravar filas (${caminhoAplicar}): ${erro.message}`;
          io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
        }
      }

      // --estado só avança sem erro de gravação e com okDepois=true (aplicar bem-sucedido ou zero correções propostas; exceção atrasada curada permanece).
      if (caminhoEstado && !erroGravacao && resultado.okDepois) {
        try {
          io.writeFile(
            caminhoEstado,
            `${JSON.stringify({ ultimaReconciliacaoEm: resultado.relatorio.geradoEm }, null, 2)}\n`,
          );
          gravacoes.estado = true;
        } catch (erro) {
          erroGravacao = `Falha ao gravar estado (${caminhoEstado}): ${erro.message}`;
          io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
        }
      }

      io.stdout(formatarRelatorio(resultado, { gravacoes, erro: erroGravacao }));
      io.stdout('');
      io.stdout(
        JSON.stringify(
          {
            ...resultado.relatorio,
            ok: resultado.okAntes,
            okAntes: resultado.okAntes,
            okDepois: resultado.okDepois,
            okProjetado: resultado.okProjetado,
            correcoesAplicadas: resultado.correcoesAplicadas,
            corrigidas: resultado.corrigidas,
            filasResultantes: resultado.filasResultantes,
            pendencias: resultado.pendencias,
            gravacoes,
            ...(erroGravacao ? { erro: erroGravacao } : {}),
          },
          null,
          2,
        ),
      );
      return !erroGravacao && resultado.okDepois ? 0 : 1;
    } catch (erro) {
      io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erro.message}`);
      return 1;
    }
  }

  io.stderr(
    `Comando desconhecido: "${comando ?? ''}". Use "validar [caminho]" ou "reconciliar <snapshot.json> [--padrao <caminho>] [--estado <caminho>] [--aplicar <caminho-filas.json>]".`,
  );
  return 2;
}

const executadoDireto =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (executadoDireto) {
  process.exitCode = executarCli(process.argv.slice(2));
}
