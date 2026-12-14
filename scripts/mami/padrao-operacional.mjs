import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CADENCIA_PADRAO_HORAS = 6;
export const FUSO_OPERACIONAL = 'America/Boa_Vista';

const CAMINHO_PADRAO_DEFAULT = 'docs/fluxo/padrao-operacional.md';
const CADENCIA_MIN_HORAS = 1;
const CADENCIA_MAX_HORAS = 168;
const MS_POR_HORA = 60 * 60 * 1000;
const OFFSET_BOA_VISTA_MS = -4 * MS_POR_HORA;
const TOLERANCIA_FUTURO_SNAPSHOT_MS = 5 * 60 * 1000;
const MAX_SALTOS_SYMLINK = 40;
const MAX_TENTATIVAS_TEMP = 8;

const ESTADOS_FILA = new Set(['aguardando', 'despachada', 'bloqueada', 'concluida']);
const ESTADOS_ISSUE = new Set(['open', 'closed']);
const ESTADOS_PR = new Set(['open', 'closed', 'merged']);
const REGEX_DONO_MULTIPLO =
  /[,;+/&|—]|--|\s+(?:e|ou|and|[-–—])\s+|@[\p{L}\p{N}_-]+.*@[\p{L}\p{N}_-]+/iu;
const DONOS_PLACEHOLDER = new Set([
  '?',
  '??',
  '-',
  '...',
  'tbd',
  'todo',
  'tba',
  'n/a',
  'n.a',
  'a definir',
  'definir',
  'dono',
  'responsável',
  'responsavel',
  'turma',
  'equipe',
  'time',
  'todos',
  'ninguém',
  'ninguem',
  'pendente',
  'nenhum',
  'none',
  'unknown',
  'desconhecido',
  'sem dono',
  'indefinido',
]);
const REGEX_TEM_LETRA = /\p{L}/u;
const REGEX_SHA40 = /^[0-9a-f]{40}$/i;
const REGEX_SECAO_RELEITURA_GERAL = /^##[ \t]+Releitura\b/i;
const REGEX_SECAO_RELEITURA_EXATA = /^##[ \t]+Releitura\s+obrigatória\s+no\s+início\s+de\s+ciclo\s*$/i;
const REGEX_ITEM_RELEITURA_RELER = /^[ \t]*-[ \t]+\[([ xX])\][ \t]+.*\breler\b/i;
const REGEX_SECAO_PROXIMOS_PASSOS = /^##[ \t]+Pr[oó]ximos\s+passos\s*$/i;
const REGEX_TEXTO_PROXIMOS_PASSOS = /\bpr[oó]ximos\s+passos\b/i;
const REGEX_BRANCO_ASCII = /^[ \t]*$/;
// I78: whitespace estrutural do CommonMark é só espaço/tab (NBSP, FF, U+2003 etc. são caracteres
// comuns). `String#trim`/`\s` aceitam espaços Unicode e não servem para decidir estrutura.
function aparaBrancoAscii(texto) {
  return texto.replace(/^[ \t]+|[ \t]+$/g, '');
}
const REGEX_MARCADOR_LISTA = /^ {0,3}([-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const REGEX_SUBLINHADO_SETEXT = /^ {0,3}(?:=+|-+)[ \t]*$/;
const REGEX_THEMATIC_BREAK = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
// Homóglifos/espaços visuais em branco fora de \s e \p{Cf} (U+2800 Braille Blank, U+3164/U+FFA0/U+115F/U+1160 Hangul Fillers, U+0085 NEL).
const REGEX_ESPACOS_VISUAIS_FORA_S = /[\u0085\u115F\u1160\u2800\u3164\uFFA0]/g;
const REGEX_TAGS_SEPARADORAS_HEADING =
  /^(?:br|p|div|li|tr|td|th|hr|h[1-6]|section|article|header|footer|aside|main|nav|blockquote|pre|ul|ol|dl|dt|dd|table)$/i;
const ENTIDADES_HTML_NOMEADAS = {
  nbsp: ' ',
  nonbreakingspace: ' ',
  ensp: ' ',
  emsp: ' ',
  emsp13: ' ',
  emsp14: ' ',
  numsp: ' ',
  puncsp: ' ',
  thinsp: ' ',
  thinspace: ' ',
  hairsp: ' ',
  verythinspace: ' ',
  mediumspace: ' ',
  thickspace: ' ',
  tab: ' ',
  newline: ' ',
  zerowidthspace: '',
  zwnj: '',
  zwj: '',
  lrm: '',
  rlm: '',
  applyfunction: '',
  af: '',
  invisibletimes: '',
  it: '',
  invisiblecomma: '',
  ic: '',
  negativeverythinspace: '',
  negativethinspace: '',
  negativemediumspace: '',
  negativethickspace: '',
  nobreak: '',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  shy: '',
  mdash: '—',
  ndash: '–',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  iacute: 'í',
  igrave: 'ì',
  icirc: 'î',
  iuml: 'ï',
  oacute: 'ó',
  ograve: 'ò',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  uacute: 'ú',
  ugrave: 'ù',
  ucirc: 'û',
  uuml: 'ü',
  ccedil: 'ç',
  ntilde: 'ñ',
};
const REGEX_LINHA_COM_CAMPO_PASSO =
  /(?<![\p{L}\p{N}])[*_`~]*(?:dono|prazo)[*_`~]*\s*:/iu;
const REGEX_DONO_INLINE = /(?<![\p{L}\p{N}])[*_`~]*dono[*_`~]*\s*:/giu;
const REGEX_PRAZO_INLINE = /(?<![\p{L}\p{N}])[*_`~]*prazo[*_`~]*\s*:/giu;
const REGEX_CERCA_INDENTADA = /^[ \t]+(`{3,}|~{3,})/;
const REGEX_ABERTURA_COMENTARIO_BLOCO = /^ {0,3}<!--/;
// Delimitador de bloco Markdown (tipo 2), não sanitização de HTML5.
// O tokenizador HTML aceita --!>, mas isso não encerra o bloco CommonMark.
const FECHO_COMENTARIO_MARKDOWN = '-->';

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

function normalizarDono(dono) {
  return dono
    .replace(/\*\*|`/g, '')
    .trim()
    .replace(/^[*_~]+|[*_~]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizarDonoParaMultiplo(texto) {
  // Remove envolturas markdown de conjunções e separadores isolados (ex.: *e*, _ou_, ~~and~~, *-*) sem quebrar nomes com hífen.
  return texto.replace(/(^|\s)[*_~`]*(e|ou|and|[-–—])[*_~`]*(?=\s|$)/gi, '$1$2');
}

function analisarPlaceholderDono(texto) {
  let atual = texto.trim();
  let ehTemplateAngular = /^<[^<>]+>$/.test(atual);
  let mudou = true;
  while (mudou) {
    if (/^<[^<>]+>$/.test(atual)) {
      ehTemplateAngular = true;
    }
    mudou = false;
    const semPontuacao = atual.replace(/^[.,;:!?…]+|[.,;:!?…]+$/g, '').trim();
    if (semPontuacao !== atual) {
      atual = semPontuacao;
      mudou = true;
      continue;
    }
    const semMarkdown = atual.replace(/^[*_~`]+|[*_~`]+$/g, '').trim();
    if (semMarkdown !== atual) {
      atual = semMarkdown;
      mudou = true;
      continue;
    }
    for (const [abre, fecha] of [
      ['[', ']'],
      ['<', '>'],
      ['(', ')'],
      ['{', '}'],
      ['"', '"'],
      ["'", "'"],
    ]) {
      if (atual.length >= 2 && atual.startsWith(abre) && atual.endsWith(fecha)) {
        if (abre === '<' && /^<[^<>]+>$/.test(atual)) {
          ehTemplateAngular = true;
        }
        atual = atual.slice(1, -1).trim();
        mudou = true;
        break;
      }
    }
  }
  if (/^<[^<>]+>$/.test(atual)) {
    ehTemplateAngular = true;
  }
  return {
    chave: atual.replace(/\s+/g, ' ').trim().toLowerCase(),
    ehTemplateAngular,
  };
}

function removerEnvolturaSimetrica(texto) {
  let atual = texto.trim();
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const delimitador of ['**', '__', '~~', '`', '*', '_']) {
      if (
        atual.length > delimitador.length * 2 &&
        atual.startsWith(delimitador) &&
        atual.endsWith(delimitador)
      ) {
        const interno = atual.slice(delimitador.length, -delimitador.length);
        // Só remove se não houver delimitador igual no meio (evita fundir "**dono:** ... **Russell**").
        if (!interno.includes(delimitador)) {
          atual = interno.trim();
          mudou = true;
          break;
        }
      }
    }
  }
  return atual;
}

function extrairRotuloCampoSegmento(segmento) {
  const semEnvoltura = removerEnvolturaSimetrica(segmento);
  const match = /^([*_`~]*)(dono|prazo)([*_`~]*)\s*:(.*)$/i.exec(semEnvoltura);
  if (!match) return null;
  const [, abre, campoRaw, fechaAntes, restoRaw] = match;
  const campo = campoRaw.toLowerCase();
  let resto = restoRaw;
  if (abre) {
    const esperado = [...abre].reverse().join('');
    if (fechaAntes !== esperado && esperado.startsWith(fechaAntes)) {
      const restante = esperado.slice(fechaAntes.length);
      if (resto.startsWith(restante)) {
        resto = resto.slice(restante.length);
      } else {
        const aparadoInicio = resto.trimStart();
        if (
          aparadoInicio.startsWith(restante) &&
          (aparadoInicio.length === restante.length || /\s/.test(aparadoInicio[restante.length]))
        ) {
          resto = aparadoInicio.slice(restante.length);
        }
      }
    }
  }
  const valor = resto.trim();
  return { campo, valor: valor || null };
}

function tokenizarCodigoInline(linha) {
  const segmentos = [];
  let textoInicio = 0;
  let i = 0;
  while (i < linha.length) {
    if (linha[i] !== '`') {
      i += 1;
      continue;
    }
    let fimAbre = i;
    while (fimAbre < linha.length && linha[fimAbre] === '`') {
      fimAbre += 1;
    }
    const tamanho = fimAbre - i;
    let busca = fimAbre;
    let achou = -1;
    while (busca < linha.length) {
      const prox = linha.indexOf('`', busca);
      if (prox === -1) break;
      let fimFecha = prox;
      while (fimFecha < linha.length && linha[fimFecha] === '`') {
        fimFecha += 1;
      }
      if (fimFecha - prox === tamanho) {
        achou = fimFecha;
        break;
      }
      busca = fimFecha;
    }
    if (achou !== -1) {
      if (i > textoInicio) {
        segmentos.push({
          tipo: 'texto',
          valor: linha.slice(textoInicio, i),
          inicio: textoInicio,
          fim: i,
        });
      }
      segmentos.push({
        tipo: 'codigo',
        valor: linha.slice(i, achou),
        inicio: i,
        fim: achou,
      });
      i = achou;
      textoInicio = achou;
    } else {
      i = fimAbre;
    }
  }
  if (textoInicio < linha.length) {
    segmentos.push({
      tipo: 'texto',
      valor: linha.slice(textoInicio),
      inicio: textoInicio,
      fim: linha.length,
    });
  }
  return segmentos;
}

function posAposFechoComentarioHtml(linha, abertura = null) {
  // <!--> e <!---> compartilham hífens com a abertura na mesma linha.
  const inicio = abertura === null ? 0 : abertura + 2;
  const pos = linha.indexOf(FECHO_COMENTARIO_MARKDOWN, inicio);
  return pos < 0 ? -1 : pos + FECHO_COMENTARIO_MARKDOWN.length;
}

function processarLinhaComentarioHtml(linha, emComentarioHtmlInicial) {
  let emComentarioHtml = emComentarioHtmlInicial;
  let pos = 0;
  let textoVisivel = '';
  let inlineAberto = false;

  if (emComentarioHtml) {
    // Mesmo em crase, o delimitador encerra o bloco tipo 2.
    const fim = posAposFechoComentarioHtml(linha);
    if (fim === -1) {
      return { emComentarioHtml: true, textoVisivel: '', inlineAberto: false };
    }
    emComentarioHtml = false;
    pos = fim;
  } else if (REGEX_ABERTURA_COMENTARIO_BLOCO.test(linha)) {
    // Bloco HTML multilinha só abre com ^ {0,3}<!--; uma vez aberto, o primeiro "-->" fecha, inclusive em crase.
    const inicioBloco = linha.indexOf('<!--');
    textoVisivel += linha.slice(0, inicioBloco);
    const fim = posAposFechoComentarioHtml(linha, inicioBloco);
    if (fim === -1) {
      return { emComentarioHtml: true, textoVisivel, inlineAberto: false };
    }
    pos = fim;
  }

  while (pos < linha.length) {
    // Código inline só protege a abertura (<!--) fora do estado de comentário.
    const restante = linha.slice(pos);
    const segmentos = tokenizarCodigoInline(restante);
    let avancouComentario = false;

    for (const seg of segmentos) {
      if (seg.tipo === 'codigo') {
        textoVisivel += seg.valor;
        const ultimoAbre = seg.valor.lastIndexOf('<!--');
        if (ultimoAbre !== -1) {
          const posAbsAbre = pos + seg.inicio + ultimoAbre;
          if (posAposFechoComentarioHtml(linha, posAbsAbre) === -1) {
            inlineAberto = true;
          }
        }
        continue;
      }

      const idxAbre = seg.valor.indexOf('<!--');
      if (idxAbre === -1) {
        textoVisivel += seg.valor;
        continue;
      }

      const posAbsAbre = pos + seg.inicio + idxAbre;
      textoVisivel += seg.valor.slice(0, idxAbre);
      // Dentro do estado de comentário, o primeiro "-->" fecha, inclusive em crase.
      const fim = posAposFechoComentarioHtml(linha, posAbsAbre);
      if (fim === -1) {
        // Fail-closed: <!-- no meio da linha sem fecho na mesma linha reprova e não abre bloco multilinha.
        inlineAberto = true;
        textoVisivel += seg.valor.slice(idxAbre);
        continue;
      }

      pos = fim;
      avancouComentario = true;
      break;
    }

    if (!avancouComentario) {
      break;
    }
  }

  return { emComentarioHtml, textoVisivel, inlineAberto };
}

function extrairLinhasForaDeCodigo(linhas, linhasDefinicao) {
  const resultado = [];
  const linhasOriginaisSemComentario = [];
  const fechosComentarioMultilinha = new Set();
  const cercasIndentadas = [];
  const comentariosHtmlInlineAbertos = [];
  let cercaAtiva = null;
  let emComentarioHtml = false;

  for (const [i, linha] of linhas.entries()) {
    // I80: títulos e rótulos não abrem cercas ou comentários nem fornecem campos ou headings.
    if (linhasDefinicao.has(i)) {
      resultado.push('');
      linhasOriginaisSemComentario.push('');
      continue;
    }
    // Qualquer linha cerca indentada reprova em qualquer estado (fora/dentro de cerca ou comentário).
    if (REGEX_CERCA_INDENTADA.test(linha)) {
      cercasIndentadas.push(linha);
    }

    if (cercaAtiva) {
      // Fechamento de cerca reconhecido somente na coluna 0 (fail-closed).
      const matchFechamento = /^(`{3,}|~{3,})[ \t]*$/.exec(linha);
      if (
        matchFechamento &&
        matchFechamento[1][0] === cercaAtiva.char &&
        matchFechamento[1].length >= cercaAtiva.tamanho
      ) {
        cercaAtiva = null;
      }
      resultado.push('');
      linhasOriginaisSemComentario.push('');
      continue;
    }

    if (!emComentarioHtml) {
      // Abertura de cerca reconhecida somente na coluna 0; indentação >= 1 espaço/tab não abre cerca.
      const matchAbertura = /^(`{3,}|~{3,})(.*)$/.exec(linha);
      if (matchAbertura) {
        const delimitador = matchAbertura[1];
        const info = matchAbertura[2];
        const char = delimitador[0];
        // Em CommonMark, info string de cerca de backticks não pode conter backtick (evita confundir código inline).
        if (char === '~' || !info.includes('`')) {
          cercaAtiva = { char, tamanho: delimitador.length };
          resultado.push('');
          linhasOriginaisSemComentario.push('');
          continue;
        }
      }
    }

    if (!emComentarioHtml && !linha.includes('<!--')) {
      resultado.push(linha);
      linhasOriginaisSemComentario.push(linha);
      continue;
    }

    // Comentários HTML: bloco multilinha só abre com ^ {0,3}<!--; código inline só protege a abertura e, dentro de comentário, o primeiro --> fecha.
    const estadoLinha = processarLinhaComentarioHtml(linha, emComentarioHtml);
    // I86: a linha inteira do fecho pertence ao tipo 2. Preserve a sobra
    // para títulos HTML já abertos, sem iniciar outro bloco Markdown.
    if (emComentarioHtml && !estadoLinha.emComentarioHtml) fechosComentarioMultilinha.add(i);
    emComentarioHtml = estadoLinha.emComentarioHtml;
    if (estadoLinha.inlineAberto) {
      comentariosHtmlInlineAbertos.push(linha);
    }
    // I79: null preserva o índice de uma linha só de comentário sem criar um branco.
    // Um branco real, inclusive dentro de comentário multilinha, continua encerrando o bloco.
    const ocultada =
      !REGEX_BRANCO_ASCII.test(linha) && /^[ \t>]*$/.test(estadoLinha.textoVisivel);
    resultado.push(ocultada ? null : estadoLinha.textoVisivel);
    // Linha tocada por comentário HTML não pode fabricar sublinhado setext nem thematic break puro (CommonMark).
    linhasOriginaisSemComentario.push('');
  }

  return {
    linhas: resultado,
    linhasOriginaisSemComentario,
    fechosComentarioMultilinha,
    blocoCodigoAberto: cercaAtiva !== null,
    cercasIndentadas,
    comentarioHtmlAberto: emComentarioHtml,
    comentariosHtmlInlineAbertos,
  };
}

function resolverRelogioOperacionalMs(agora) {
  if (agora === undefined || agora === null) {
    return Date.now();
  }
  if (typeof agora === 'function') {
    return resolverRelogioOperacionalMs(agora());
  }
  if (typeof agora === 'number') {
    if (!Number.isFinite(agora)) {
      throw new Error(`Relógio operacional inválido: ${String(agora)}`);
    }
    return agora;
  }
  const ms = parseInstanteMs(agora);
  if (ms === null) {
    throw new Error(`Relógio operacional inválido: ${String(agora)}`);
  }
  return ms;
}

function resolverCaminhoCanonico(caminho, io, saltos = 0) {
  if (saltos > MAX_SALTOS_SYMLINK) {
    throw new Error(
      `Symlink inválido: limite de ${MAX_SALTOS_SYMLINK} saltos excedido ao resolver "${caminho}".`,
    );
  }
  const absoluto = path.resolve(caminho);

  if (typeof io.realpath === 'function') {
    try {
      return path.resolve(io.realpath(absoluto));
    } catch (erro) {
      if (erro?.code === 'ELOOP') {
        throw new Error(`Symlink em loop detectado ao resolver "${caminho}".`);
      }
      if (!erro || (erro.code !== 'ENOENT' && erro.code !== 'ENOTDIR')) {
        throw erro;
      }
    }
  }

  const partesPendentes = [];
  let atual = absoluto;

  while (true) {
    if (typeof io.lstat === 'function' && typeof io.readlink === 'function') {
      let infoLstat = null;
      try {
        infoLstat = io.lstat(atual);
      } catch (erroLstat) {
        if (erroLstat?.code === 'ELOOP') {
          throw new Error(`Symlink em loop detectado ao resolver "${atual}".`);
        }
        if (!erroLstat || (erroLstat.code !== 'ENOENT' && erroLstat.code !== 'ENOTDIR')) {
          throw erroLstat;
        }
      }

      if (infoLstat) {
        if (typeof infoLstat.isSymbolicLink === 'function' && infoLstat.isSymbolicLink()) {
          const destinoLink = io.readlink(atual);
          let dirPai = path.dirname(atual);
          if (typeof io.realpath === 'function') {
            try {
              dirPai = path.resolve(io.realpath(dirPai));
            } catch {
              // Mantém dirPai resolvido lexicalmente se o mock não rastrear diretórios.
            }
          }
          const alvoResolvido = path.resolve(dirPai, destinoLink);
          const proximo =
            partesPendentes.length > 0
              ? path.resolve(alvoResolvido, ...partesPendentes)
              : alvoResolvido;
          return resolverCaminhoCanonico(proximo, io, saltos + 1);
        }

        let baseCanonico = atual;
        if (typeof io.realpath === 'function') {
          try {
            baseCanonico = path.resolve(io.realpath(atual));
          } catch (erroReal) {
            if (erroReal?.code === 'ELOOP') {
              throw new Error(`Symlink em loop detectado ao resolver "${atual}".`);
            }
            if (!erroReal || (erroReal.code !== 'ENOENT' && erroReal.code !== 'ENOTDIR')) {
              throw erroReal;
            }
          }
        }
        return partesPendentes.length > 0
          ? path.resolve(baseCanonico, ...partesPendentes)
          : baseCanonico;
      }
    } else if (typeof io.realpath === 'function') {
      try {
        const realAtual = path.resolve(io.realpath(atual));
        return partesPendentes.length > 0
          ? path.resolve(realAtual, ...partesPendentes)
          : realAtual;
      } catch (erroReal) {
        if (erroReal?.code === 'ELOOP') {
          throw new Error(`Symlink em loop detectado ao resolver "${atual}".`);
        }
        if (!erroReal || (erroReal.code !== 'ENOENT' && erroReal.code !== 'ENOTDIR')) {
          return absoluto;
        }
      }
    }

    const pai = path.dirname(atual);
    if (pai === atual) {
      return partesPendentes.length > 0 ? path.resolve(atual, ...partesPendentes) : absoluto;
    }
    partesPendentes.unshift(path.basename(atual));
    atual = pai;
  }
}

function obterInfoFisica(caminho, io) {
  if (typeof io.stat !== 'function') return { identidade: null, nlink: null };
  try {
    const info = io.stat(caminho);
    if (!info) return { identidade: null, nlink: null };
    const identidade =
      (typeof info.dev === 'number' || typeof info.dev === 'bigint') &&
      (typeof info.ino === 'number' || typeof info.ino === 'bigint')
        ? `${String(info.dev)}:${String(info.ino)}`
        : null;
    const nlink =
      typeof info.nlink === 'number' || typeof info.nlink === 'bigint'
        ? Number(info.nlink)
        : null;
    return { identidade, nlink };
  } catch (erro) {
    if (erro?.code === 'ENOENT' || erro?.code === 'ENOTDIR') {
      return { identidade: null, nlink: null };
    }
    if (erro?.code === 'ELOOP') {
      throw new Error(`Symlink em loop detectado ao inspecionar "${caminho}".`);
    }
    throw erro;
  }
}

function caminhosColidem(a, b) {
  if (a.canonico === b.canonico) return true;
  if (a.identidade !== null && b.identidade !== null && a.identidade === b.identidade) {
    return true;
  }
  return false;
}

function validarEsquemaEstado(valor, caminhoEstado) {
  if (!ehObjetoPlano(valor)) {
    throw new Error(
      `Arquivo de estado inválido (${caminhoEstado}): esperado objeto JSON {"ultimaReconciliacaoEm": "<ISO-8601 completo com offset>"}.`,
    );
  }
  const chaves = Object.keys(valor);
  if (chaves.length !== 1 || chaves[0] !== 'ultimaReconciliacaoEm') {
    throw new Error(
      `Arquivo de estado inválido (${caminhoEstado}): esquema deve conter exatamente a chave "ultimaReconciliacaoEm" (sem chaves extras).`,
    );
  }
  if (typeof valor.ultimaReconciliacaoEm !== 'string') {
    throw new Error(
      `Arquivo de estado inválido (${caminhoEstado}): "ultimaReconciliacaoEm" deve ser string ISO-8601 completa com offset.`,
    );
  }
  const ms = parseInstanteMs(valor.ultimaReconciliacaoEm);
  if (ms === null) {
    throw new Error(
      `Arquivo de estado inválido (${caminhoEstado}): "ultimaReconciliacaoEm" inválido ("${valor.ultimaReconciliacaoEm}"); esperado instante completo com data, hora e offset.`,
    );
  }
  return { ms, iso: new Date(ms).toISOString() };
}

let contadorTempAtomico = 0;

function gravarAtomicamente(caminhoDestino, conteudo, io) {
  const dir = path.dirname(caminhoDestino);
  const base = path.basename(caminhoDestino);

  let caminhoTemp = null;
  let tempCriado = false;

  for (let tentativa = 0; tentativa < MAX_TENTATIVAS_TEMP; tentativa += 1) {
    contadorTempAtomico += 1;
    const nomeTemp = `.${base}.tmp.${process.pid}.${contadorTempAtomico}.${Math.random().toString(36).slice(2, 10)}`;
    const candidato = path.join(dir, nomeTemp);

    try {
      io.writeFile(candidato, conteudo, { flag: 'wx' });
      caminhoTemp = candidato;
      tempCriado = true;
      break;
    } catch (erro) {
      if (erro?.code === 'EEXIST') {
        // Nunca faz unlink de arquivo preexistente (pode pertencer a outro processo); tenta novo nome ou aborta.
        if (tentativa + 1 < MAX_TENTATIVAS_TEMP) {
          continue;
        }
        throw erro;
      }
      if (typeof io.unlink === 'function') {
        try {
          io.unlink(candidato);
        } catch {
          // Melhor esforço: remove temporário órfão sem mascarar o erro original.
        }
      }
      throw erro;
    }
  }

  try {
    io.rename(caminhoTemp, caminhoDestino);
  } catch (erro) {
    if (tempCriado && typeof io.unlink === 'function') {
      try {
        io.unlink(caminhoTemp);
      } catch {
        // Melhor esforço: remove temporário órfão sem mascarar o erro original.
      }
    }
    throw erro;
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

function decodificarEntidadesHtml(texto) {
  return texto.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]*));/g,
    (match, dec, hex, nome) => {
      if (dec !== undefined) {
        const cp = Number.parseInt(dec, 10);
        if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          return '\uFFFD';
        }
        return String.fromCodePoint(cp);
      }
      if (hex !== undefined) {
        const cp = Number.parseInt(hex, 16);
        if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          return '\uFFFD';
        }
        return String.fromCodePoint(cp);
      }
      const chave = nome.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(ENTIDADES_HTML_NOMEADAS, chave)) {
        return ENTIDADES_HTML_NOMEADAS[chave];
      }
      return match;
    },
  );
}

function ehLetraAscii(ch) {
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function ehCharNomeTagAscii(ch) {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 45
  );
}

function ehInicioNomeAttrAscii(ch) {
  return ehLetraAscii(ch) || ch === '_' || ch === ':';
}

function ehCharNomeAttrAscii(ch) {
  return ehCharNomeTagAscii(ch) || ch === '_' || ch === '.' || ch === ':';
}

function ehEspacoHtml(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function analisarTagHtmlEm(texto, inicio) {
  // Gramática estrita de tag HTML CommonMark (§6.6): nome ASCII [A-Za-z][A-Za-z0-9-]*,
  // atributos ASCII com valor entre aspas simples/duplas ou sem aspas (onde '/' faz parte do valor;
  // autofechamento '/>' só ocorre após nome de tag, valor entre aspas, atributo booleano ou espaço).
  const len = texto.length;
  if (inicio >= len || texto[inicio] !== '<') return null;
  let i = inicio + 1;
  if (i >= len) return null;

  if (texto[i] === '/') {
    i += 1;
    if (i >= len || !ehLetraAscii(texto[i])) return null;
    const inicioNome = i;
    while (i < len && ehCharNomeTagAscii(texto[i])) i += 1;
    const nome = texto.slice(inicioNome, i);
    while (i < len && ehEspacoHtml(texto[i])) i += 1;
    if (i < len && texto[i] === '>') {
      return { fim: i + 1, nome, ehFecho: true, autoFechada: false };
    }
    return null;
  }

  if (!ehLetraAscii(texto[i])) return null;
  const inicioNome = i;
  while (i < len && ehCharNomeTagAscii(texto[i])) i += 1;
  const nome = texto.slice(inicioNome, i);
  if (i >= len) return null;

  if (texto[i] === '>') {
    return { fim: i + 1, nome, ehFecho: false, autoFechada: false };
  }
  if (texto[i] === '/') {
    if (i + 1 < len && texto[i + 1] === '>') {
      return { fim: i + 2, nome, ehFecho: false, autoFechada: true };
    }
    return null;
  }
  if (!ehEspacoHtml(texto[i])) return null;
  while (i < len && ehEspacoHtml(texto[i])) i += 1;

  while (i < len) {
    const ch = texto[i];
    if (ch === '>') {
      return { fim: i + 1, nome, ehFecho: false, autoFechada: false };
    }
    if (ch === '/') {
      if (i + 1 < len && texto[i + 1] === '>') {
        return { fim: i + 2, nome, ehFecho: false, autoFechada: true };
      }
      return null;
    }
    if (!ehInicioNomeAttrAscii(ch)) return null;
    while (i < len && ehCharNomeAttrAscii(texto[i])) i += 1;

    const posAposNome = i;
    while (i < len && ehEspacoHtml(texto[i])) i += 1;
    const teveEspacoAposNome = i > posAposNome;
    if (i >= len) return null;

    if (texto[i] === '>') {
      return { fim: i + 1, nome, ehFecho: false, autoFechada: false };
    }
    if (texto[i] === '/') {
      if (i + 1 < len && texto[i + 1] === '>') {
        return { fim: i + 2, nome, ehFecho: false, autoFechada: true };
      }
      return null;
    }
    if (texto[i] === '=') {
      i += 1;
      while (i < len && ehEspacoHtml(texto[i])) i += 1;
      if (i >= len) return null;
      const q = texto[i];
      if (q === '"' || q === "'") {
        const fechaQ = texto.indexOf(q, i + 1);
        if (fechaQ === -1) return null;
        i = fechaQ + 1;
        if (i >= len) return null;
        if (texto[i] === '>') {
          return { fim: i + 1, nome, ehFecho: false, autoFechada: false };
        }
        if (texto[i] === '/') {
          if (i + 1 < len && texto[i + 1] === '>') {
            return { fim: i + 2, nome, ehFecho: false, autoFechada: true };
          }
          return null;
        }
        if (!ehEspacoHtml(texto[i])) return null;
        while (i < len && ehEspacoHtml(texto[i])) i += 1;
      } else {
        // Valor sem aspas: '/' faz parte do valor e nunca vira autofechamento ao colar em '>'.
        const inicioVal = i;
        while (i < len && !ehEspacoHtml(texto[i]) && !'"\'=<>`'.includes(texto[i])) {
          i += 1;
        }
        if (i === inicioVal || i >= len) return null;
        if (texto[i] === '>') {
          return { fim: i + 1, nome, ehFecho: false, autoFechada: false };
        }
        if (!ehEspacoHtml(texto[i])) return null;
        while (i < len && ehEspacoHtml(texto[i])) i += 1;
      }
    } else if (!teveEspacoAposNome) {
      return null;
    }
  }

  return null;
}

function removerTagsHtmlHeading(texto) {
  // Remove somente tags HTML válidas pela gramática CommonMark (nome/atributos ASCII, aspas simples/duplas,
  // '/' em valor sem aspas sem autofechamento) em pilha O(n) para sanear tags aninhadas (<scr<script>ipt>),
  // mantendo qualquer '<...>' inválido (<Próximos passos>, x<y Próximos passos>, autolinks) como texto visível.
  if (!texto.includes('<') || !texto.includes('>')) return texto;
  const ultimoMaior = texto.lastIndexOf('>');
  const saida = [];
  const pilhaAbre = [];

  for (let i = 0; i < texto.length; i += 1) {
    const ch = texto[i];
    if (ch === '<' && i < ultimoMaior) {
      const tagDireta = analisarTagHtmlEm(texto, i);
      if (tagDireta) {
        if (pilhaAbre.length === 0 && REGEX_TAGS_SEPARADORAS_HEADING.test(tagDireta.nome)) {
          saida.push(' ');
        }
        i = tagDireta.fim - 1;
        continue;
      }
      if (i + 1 < texto.length && (ehLetraAscii(texto[i + 1]) || texto[i + 1] === '/')) {
        pilhaAbre.push(saida.length);
      }
      saida.push(ch);
    } else if (ch === '>' && pilhaAbre.length > 0) {
      const inicioTag = pilhaAbre.pop();
      const candidato = `${saida.slice(inicioTag).join('')}>`;
      const tagAninhada = analisarTagHtmlEm(candidato, 0);
      if (tagAninhada && tagAninhada.fim === candidato.length) {
        saida.length = inicioTag;
        if (pilhaAbre.length === 0 && REGEX_TAGS_SEPARADORAS_HEADING.test(tagAninhada.nome)) {
          saida.push(' ');
        }
      } else {
        saida.push(ch);
      }
    } else {
      saida.push(ch);
    }
  }
  return saida.join('');
}

function ehPontuacaoAscii(ch) {
  const code = ch.charCodeAt(0);
  return (
    (code >= 0x21 && code <= 0x2f) ||
    (code >= 0x3a && code <= 0x40) ||
    (code >= 0x5b && code <= 0x60) ||
    (code >= 0x7b && code <= 0x7e)
  );
}

function ehEspacoInlineLink(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function consumirDestinoLinkParenteses(texto, inicioAbre) {
  // Gramática CommonMark (§6.3): destino entre '<...>' ou destino sem espaços com parênteses balanceados
  // (apóstrofo/aspas são literais no destino; '\' só escapa pontuação ASCII), seguido opcionalmente por
  // espaço + título em "...", '...' ou (...).
  const len = texto.length;
  let i = inicioAbre + 1;
  while (i < len && ehEspacoInlineLink(texto[i])) i += 1;
  if (i >= len) return -1;
  if (texto[i] === ')') return i + 1;

  if (texto[i] === '<') {
    i += 1;
    let fechouAngular = false;
    while (i < len) {
      const ch = texto[i];
      if (ch === '\\' && i + 1 < len && ehPontuacaoAscii(texto[i + 1])) {
        i += 2;
        continue;
      }
      if (ch === '>') {
        fechouAngular = true;
        i += 1;
        break;
      }
      if (ch === '<' || ch === '\n' || ch === '\r') {
        return -1;
      }
      i += 1;
    }
    if (!fechouAngular) return -1;
  } else {
    let profDest = 0;
    const inicioDest = i;
    while (i < len) {
      const ch = texto[i];
      if (ch === '\\' && i + 1 < len && ehPontuacaoAscii(texto[i + 1])) {
        i += 2;
        continue;
      }
      if (ch === '(') {
        profDest += 1;
        i += 1;
        continue;
      }
      if (ch === ')') {
        if (profDest === 0) {
          return i + 1;
        }
        profDest -= 1;
        i += 1;
        continue;
      }
      const code = ch.charCodeAt(0);
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || code < 0x20 || code === 0x7f) {
        break;
      }
      i += 1;
    }
    if (profDest !== 0 || i === inicioDest) return -1;
  }

  const inicioEspacos = i;
  while (i < len && ehEspacoInlineLink(texto[i])) i += 1;
  const teveEspaco = i > inicioEspacos;
  if (i >= len) return -1;
  if (texto[i] === ')') return i + 1;

  if (!teveEspaco) return -1;
  const delim = texto[i];
  if (delim === '"' || delim === "'") {
    i += 1;
    let fechouTitulo = false;
    while (i < len) {
      const ch = texto[i];
      if (ch === '\\' && i + 1 < len && ehPontuacaoAscii(texto[i + 1])) {
        i += 2;
        continue;
      }
      if (ch === delim) {
        fechouTitulo = true;
        i += 1;
        break;
      }
      i += 1;
    }
    if (!fechouTitulo) return -1;
  } else if (delim === '(') {
    i += 1;
    let fechouTitulo = false;
    while (i < len) {
      const ch = texto[i];
      if (ch === '\\' && i + 1 < len && ehPontuacaoAscii(texto[i + 1])) {
        i += 2;
        continue;
      }
      if (ch === '(') return -1;
      if (ch === ')') {
        fechouTitulo = true;
        i += 1;
        break;
      }
      i += 1;
    }
    if (!fechouTitulo) return -1;
  } else {
    return -1;
  }

  while (i < len && ehEspacoInlineLink(texto[i])) i += 1;
  if (i < len && texto[i] === ')') return i + 1;
  return -1;
}

function normalizarRotuloReferencia(rotulo) {
  // I78 (CommonMark §4.7): apara e colapsa só espaço, tab e fim de linha; NBSP/U+2003/FF
  // fazem parte do rótulo e distinguem `[a\u00a0b]` de `[a b]`.
  return rotulo.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '').replace(/[ \t\r\n]+/g, ' ').toLowerCase();
}

function consumirDestinoDefinicaoReferencia(texto, inicio) {
  const len = texto.length;
  let i = inicio;
  if (i >= len) return -1;
  if (texto[i] === '<') {
    i += 1;
    while (i < len) {
      const ch = texto[i];
      if (ch === '\\' && i + 1 < len && ehPontuacaoAscii(texto[i + 1])) {
        i += 2;
        continue;
      }
      if (ch === '>') return i + 1;
      if (ch === '<' || ch === '\n' || ch === '\r') return -1;
      i += 1;
    }
    return -1;
  }
  let prof = 0;
  const inicioDest = i;
  while (i < len) {
    const ch = texto[i];
    if (ch === '\\' && i + 1 < len && ehPontuacaoAscii(texto[i + 1])) {
      i += 2;
      continue;
    }
    if (ch === '(') {
      prof += 1;
      i += 1;
      continue;
    }
    if (ch === ')') {
      if (prof === 0) return -1;
      prof -= 1;
      i += 1;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || code < 0x20 || code === 0x7f) {
      break;
    }
    i += 1;
  }
  if (prof !== 0 || i === inicioDest) return -1;
  return i;
}

// Tipos 1–5 terminam na primeira linha com o delimitador, inclusive na abertura.
function obterFechoHtml(texto) {
  if (/^ {0,3}<(?:pre|script|style|textarea)(?:[ \t>]|$)/i.test(texto)) {
    return (linha) => /<\/(?:pre|script|style|textarea)>/i.test(linha);
  }
  if (REGEX_ABERTURA_COMENTARIO_BLOCO.test(texto)) {
    return (linha) => posAposFechoComentarioHtml(linha) !== -1;
  }
  if (/^ {0,3}<\?/.test(texto)) return (linha) => linha.includes('?>');
  if (/^ {0,3}<![A-Za-z]/.test(texto)) return (linha) => linha.includes('>');
  if (/^ {0,3}<!\[CDATA\[/.test(texto)) return (linha) => linha.includes(']]>');
  return null;
}

function ehInicioBlocoHtml(texto) {
  return (
    obterFechoHtml(texto) !== null ||
    /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t]|\/?>|$)/i.test(
      texto,
    )
  );
}

function ehInicioBlocoInterrompendoContinuacao(texto, preguicosa) {
  if (/^ {0,3}>/.test(texto)) return true;
  if (ehMarcadorListaInterrompendoParagrafo(texto)) return true;
  if (/^ {0,3}#{1,6}(?:[ \t]|$)/.test(texto)) return true;
  if (/^ {0,3}(?:`{3,}[^`]*$|~{3,})/.test(texto)) return true;
  // Uma régua interrompe mesmo sem o prefixo. Setext exige o container inteiro.
  if (REGEX_THEMATIC_BREAK.test(texto)) return true;
  if (!preguicosa && REGEX_SUBLINHADO_SETEXT.test(texto)) return true;
  if (ehInicioBlocoHtml(texto)) return true;
  return false;
}

function ehMarcadorListaInterrompendoParagrafo(texto) {
  if (REGEX_THEMATIC_BREAK.test(texto)) return false;
  const match = /^ {0,3}([-*+]|\d{1,9}[.)])(?:([ \t]+)([^ \t].*)|[ \t]*)$/.exec(texto);
  if (!match) return false;
  const marcador = match[1];
  const conteudo = match[3] ?? '';
  if (!conteudo) return false;
  if (marcador === '-' || marcador === '*' || marcador === '+') return true;
  return Number(marcador.slice(0, -1)) === 1;
}

function obterContinuacaoSimplesDefinicao(linhas, indice, estrutura) {
  if (indice >= linhas.length) return null;
  const contexto = resolverContextoLinha(linhas[indice], estrutura);
  const texto = expandirIndentacaoInicial(contexto.resto, contexto.col);
  if (REGEX_BRANCO_ASCII.test(texto)) return null;
  if (contexto.itemNoNivelLista) return null;
  if (ehInicioBlocoInterrompendoContinuacao(texto, contexto.faltouContainerPendente)) {
    return null;
  }
  return texto;
}

function consumirTituloDefinicaoMultilinha(
  linhas,
  estrutura,
  linhaInicial,
  textoInicial,
  inicioCol,
) {
  if (inicioCol >= textoInicial.length) return -1;
  const delim = textoInicial[inicioCol];
  if (delim !== '"' && delim !== "'" && delim !== '(') return -1;
  const fechaDelim = delim === '(' ? ')' : delim;

  let j = linhaInicial;
  let textoAtual = textoInicial;
  let c = inicioCol + 1;

  while (true) {
    while (c < textoAtual.length) {
      const ch = textoAtual[c];
      if (ch === '\\' && c + 1 < textoAtual.length && ehPontuacaoAscii(textoAtual[c + 1])) {
        c += 2;
        continue;
      }
      if (delim === '(' && ch === '(') {
        return -1;
      }
      if (ch === fechaDelim) {
        if (REGEX_BRANCO_ASCII.test(textoAtual.slice(c + 1))) {
          return j;
        }
        return -1;
      }
      c += 1;
    }
    j += 1;
    const proxTexto = obterContinuacaoSimplesDefinicao(
      linhas,
      j,
      estrutura,
    );
    if (proxTexto === null) return -1;
    textoAtual = proxTexto;
    c = 0;
  }
}

function extrairDefinicoesReferencia(linhas) {
  const definicoes = new Set();
  const linhasDefinicao = new Set();
  const continuacoesDefinicao = new Set();
  let pilhaContainers = [];
  let emParagrafo = false;
  let cercaContainer = null;
  let blocoHtml = null;

  for (let i = 0; i < linhas.length; i += 1) {
    const linha = linhas[i];

    if (blocoHtml) {
      const contexto = resolverContextoLinha(linha, blocoHtml.estrutura);
      if (contexto.prefixoAtivo.length === blocoHtml.estrutura.length) {
        if (blocoHtml.fecho(contexto.resto)) blocoHtml = null;
        continue;
      }
      // O container terminou. Reprocessa a linha no nível externo.
      blocoHtml = null;
    }

    if (cercaContainer) {
      const contCerca =
        cercaContainer.estrutura.length > 0
          ? removerContextoContinuacao(linha, cercaContainer.estrutura, {
              exigirListaMinimo: true,
              exigirCitacao: true,
            })
          : { texto: expandirIndentacaoInicial(linha, 0) };
      if (contCerca) {
        const matchFecho = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(contCerca.texto);
        if (
          matchFecho &&
          matchFecho[1][0] === cercaContainer.char &&
          matchFecho[1].length >= cercaContainer.tamanho
        ) {
          cercaContainer = null;
        }
        emParagrafo = false;
        continue;
      }
      cercaContainer = null;
    }

    const resPilha = resolverContextoLinha(linha, pilhaContainers);
    if (REGEX_BRANCO_ASCII.test(resPilha.resto)) {
      pilhaContainers = resPilha.prefixoAtivo;
      emParagrafo = false;
      continue;
    }

    const ctxResto = analisarRestoContainer(resPilha, emParagrafo);
    const estruturaLinha = [
      ...resPilha.prefixoAtivo,
      ...ctxResto.estrutura.map((frame) =>
        frame.tipo === 'lista'
          ? { ...frame, viuLinhaEmBranco: false }
          : { tipo: 'citacao' },
      ),
    ];
    const textoLinha = ctxResto.texto;
    const emContainerLinha = estruturaLinha.length > 0;
    const abriuNovoContainer = ctxResto.estrutura.length > 0;
    const emContinuacaoPreguicosa =
      emParagrafo && !abriuNovoContainer && resPilha.faltouContainerPendente;
    const podeIniciarDefinicao = !emParagrafo || abriuNovoContainer;

    // Blocos não-parágrafo encerram parágrafo anterior (ou não iniciam definição).
    if (/^ {0,3}#{1,6}(?:[ \t]|$)/.test(textoLinha)) {
      pilhaContainers = emContainerLinha ? marcarListasComBranco(estruturaLinha) : [];
      emParagrafo = false;
      continue;
    }

    const matchCerca = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(textoLinha);
    if (matchCerca && (matchCerca[1][0] === '~' || !matchCerca[2].includes('`'))) {
      cercaContainer = {
        char: matchCerca[1][0],
        tamanho: matchCerca[1].length,
        estrutura: estruturaLinha,
      };
      pilhaContainers = emContainerLinha ? marcarListasComBranco(estruturaLinha) : [];
      emParagrafo = false;
      continue;
    }

    // A linha bruta já impede que remover um comentário fabrique régua ou sublinhado.
    const origTexto = estruturaLinha.length > 0
      ? (removerContextoContinuacao(linha, estruturaLinha, {
          exigirListaMinimo: true,
          exigirCitacao: true,
        })?.texto ?? '')
      : expandirIndentacaoInicial(linha, 0);
    if (
      (origTexto && REGEX_THEMATIC_BREAK.test(origTexto)) ||
      (emParagrafo && !emContinuacaoPreguicosa && !abriuNovoContainer && origTexto && REGEX_SUBLINHADO_SETEXT.test(origTexto))
    ) {
      pilhaContainers = emContainerLinha ? marcarListasComBranco(estruturaLinha) : [];
      emParagrafo = false;
      continue;
    }

    if (podeIniciarDefinicao && /^ {4,}/.test(textoLinha)) {
      pilhaContainers = emContainerLinha ? marcarListasComBranco(estruturaLinha) : [];
      emParagrafo = false;
      continue;
    }

    const fecho = obterFechoHtml(textoLinha);
    const tagIsolada = podeIniciarDefinicao && /^ {0,3}</.test(textoLinha)
      ? analisarTagHtmlEm(textoLinha, textoLinha.indexOf('<'))
      : null;
    // Tipo 1 tem precedência (inclusive com atributos). <pre/> não abre tipo 1 nem 7.
    const tipo7 = tagIsolada &&
      (tagIsolada.ehFecho || !/^(?:pre|script|style|textarea)$/i.test(tagIsolada.nome)) &&
      REGEX_BRANCO_ASCII.test(textoLinha.slice(tagIsolada.fim));
    if (ehInicioBlocoHtml(textoLinha) || tipo7) {
      // Tipos 6 e 7 terminam no primeiro branco relativo ao container.
      if (!fecho || !fecho(textoLinha)) {
        blocoHtml = { estrutura: estruturaLinha, fecho: fecho ?? ((linha) => /^[ \t]*$/.test(linha)) };
      }
      pilhaContainers = estruturaLinha;
      emParagrafo = false;
      continue;
    }

    if (podeIniciarDefinicao) {
      const matchInicio = /^ {0,3}\[/.exec(textoLinha);
      if (matchInicio) {
        const posAbre = matchInicio[0].length - 1;
        let linhaFecha = -1;
        let posFecha = -1;
        let textoLinhaFecha = '';
        let rotuloPartes = [];
        let comprimentoRotulo = 0;
        let rotuloInvalido = false;

        let jRotulo = i;
        let textoAtualRotulo = textoLinha;
        let inicioScan = posAbre + 1;

        while (true) {
          let achouFecha = false;
          for (let k = inicioScan; k < textoAtualRotulo.length; k += 1) {
            const ch = textoAtualRotulo[k];
            if (ch === '\\' && k + 1 < textoAtualRotulo.length && ehPontuacaoAscii(textoAtualRotulo[k + 1])) {
              k += 1;
              continue;
            }
            if (ch === '[') {
              rotuloInvalido = true;
              break;
            }
            if (ch === ']') {
              const trecho = textoAtualRotulo.slice(inicioScan, k);
              comprimentoRotulo += trecho.length;
              if (comprimentoRotulo > 999) {
                rotuloInvalido = true;
              } else {
                rotuloPartes.push(trecho);
                linhaFecha = jRotulo;
                posFecha = k;
                textoLinhaFecha = textoAtualRotulo;
                achouFecha = true;
              }
              break;
            }
          }
          if (rotuloInvalido || achouFecha) break;
          const trechoResto = textoAtualRotulo.slice(inicioScan);
          comprimentoRotulo += trechoResto.length + 1;
          if (comprimentoRotulo > 999) {
            rotuloInvalido = true;
            break;
          }
          rotuloPartes.push(trechoResto);
          jRotulo += 1;
          const proxTexto = obterContinuacaoSimplesDefinicao(
            linhas,
            jRotulo,
            estruturaLinha,
          );
          if (proxTexto === null) {
            rotuloInvalido = true;
            break;
          }
          textoAtualRotulo = proxTexto;
          inicioScan = 0;
        }

        if (
          !rotuloInvalido &&
          linhaFecha !== -1 &&
          posFecha + 1 < textoLinhaFecha.length &&
          textoLinhaFecha[posFecha + 1] === ':'
        ) {
          const rotuloBruto = rotuloPartes.join('\n');
          const rotulo = normalizarRotuloReferencia(rotuloBruto);
          if (rotulo) {
            let linhaDest = linhaFecha;
            let resto = textoLinhaFecha.slice(posFecha + 2).replace(/^[ \t]+/, '');
            let temLinhaDest = true;
            if (resto === '') {
              const proxDest = obterContinuacaoSimplesDefinicao(
                linhas,
                linhaFecha + 1,
                estruturaLinha,
              );
              if (proxDest !== null) {
                linhaDest = linhaFecha + 1;
                resto = proxDest.replace(/^[ \t]+/, '');
              } else {
                temLinhaDest = false;
              }
            }
            if (temLinhaDest) {
              const fimDest = consumirDestinoDefinicaoReferencia(resto, 0);
              if (fimDest !== -1) {
                let pos = fimDest;
                const iniEsp = pos;
                while (pos < resto.length && (resto[pos] === ' ' || resto[pos] === '\t')) {
                  pos += 1;
                }
                let valida = false;
                let ultimaLinhaConsumida = linhaDest;
                if (pos === resto.length) {
                  valida = true;
                  const proxTitTexto = obterContinuacaoSimplesDefinicao(
                    linhas,
                    linhaDest + 1,
                    estruturaLinha,
                  );
                  if (proxTitTexto !== null) {
                    const titAparado = proxTitTexto.replace(/^[ \t]+/, '');
                    const linhaFimTit = consumirTituloDefinicaoMultilinha(
                      linhas,
                      estruturaLinha,
                      linhaDest + 1,
                      titAparado,
                      0,
                    );
                    if (linhaFimTit !== -1) {
                      ultimaLinhaConsumida = linhaFimTit;
                    }
                  }
                } else if (pos > iniEsp) {
                  const linhaFimTit = consumirTituloDefinicaoMultilinha(
                    linhas,
                    estruturaLinha,
                    linhaDest,
                    resto,
                    pos,
                  );
                  if (linhaFimTit !== -1) {
                    valida = true;
                    ultimaLinhaConsumida = linhaFimTit;
                  }
                }
                if (valida) {
                  definicoes.add(rotulo);
                  for (let j = i; j <= ultimaLinhaConsumida; j += 1) linhasDefinicao.add(j);
                  // I76: linhas seguintes da mesma definição (destino/título multilinha) são
                  // consumidas pela definição; o parsePadrao não as reprocessa como bloco próprio.
                  for (let j = i + 1; j <= ultimaLinhaConsumida; j += 1) continuacoesDefinicao.add(j);
                  pilhaContainers = emContainerLinha ? estruturaLinha : [];
                  emParagrafo = false;
                  i = ultimaLinhaConsumida;
                  continue;
                }
              }
            }
          }
        }
      }
    }

    if (emContinuacaoPreguicosa) {
      // Mantém pilhaContainers intacta através de continuação preguiçosa.
    } else if (emContainerLinha) {
      pilhaContainers = estruturaLinha;
    } else {
      pilhaContainers = [];
    }
    emParagrafo =
      !REGEX_BRANCO_ASCII.test(textoLinha) && !(podeIniciarDefinicao && /^ {4,}/.test(textoLinha));
  }
  return { definicoesReferencia: definicoes, linhasDefinicao, continuacoesDefinicao };
}

// O rótulo explícito é texto bruto, sem tokens de código, HTML ou autolink.
function fimRotuloReferencia(texto, abre) {
  for (let i = abre + 1; i < texto.length && i <= abre + 1000; i += 1) {
    if (texto[i] === '\\' && i + 1 < texto.length && ehPontuacaoAscii(texto[i + 1])) i += 1;
    else if (texto[i] === '[') break;
    else if (texto[i] === ']') return i;
  }
  return -1;
}

function ehRotuloReferenciaValido(texto, posAbre, posFecha) {
  if (posFecha === posAbre + 1) return true; // referência colapsada []
  if (posFecha - posAbre - 1 > 999) return false;
  let temVisivel = false;
  for (let i = posAbre + 1; i < posFecha; i += 1) {
    const ch = texto[i];
    if (ch === '\\' && i + 1 < posFecha && ehPontuacaoAscii(texto[i + 1])) {
      temVisivel = true;
      i += 1;
      continue;
    }
    if (ch === '[' || ch === ']') return false;
    // I78 (§4.7): o rótulo precisa de ao menos um caractere que não seja espaço, tab ou fim de linha.
    if (!/[ \t\r\n]/.test(ch)) temVisivel = true;
  }
  return temVisivel;
}

function reduzirLinksMarkdownHeading(
  texto,
  { marcarFronteira = false, definicoesReferencia = null } = {},
) {
  if (!texto.includes('[')) return texto;

  const parColchete = new Map();
  const fimCodigoInline = new Map();
  const fimTokenAngular = new Map();
  const inicioAutolink = new Set();
  // CommonMark §6.5. A leitura é ancorada no '<' e consome também colchetes da URI.
  const uri = /<[a-zA-Z][a-zA-Z0-9+.\-]{1,31}:[^<>\x00-\x20\x7f]*>/y;
  const email = /<[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-zA-Z0-9.-]+)>/y;
  const pilhaColchetes = [];
  let posExclamacaoLivre = -2;

  for (let i = 0; i < texto.length; i += 1) {
    const ch = texto[i];
    if (ch === '\\' && i + 1 < texto.length && ehPontuacaoAscii(texto[i + 1])) {
      i += 1;
      continue;
    }
    if (ch === '`') {
      let fimAbre = i;
      while (fimAbre < texto.length && texto[fimAbre] === '`') {
        fimAbre += 1;
      }
      const tamanho = fimAbre - i;
      let busca = fimAbre;
      let achou = -1;
      while (busca < texto.length) {
        const prox = texto.indexOf('`', busca);
        if (prox === -1) break;
        let fimFecha = prox;
        while (fimFecha < texto.length && texto[fimFecha] === '`') {
          fimFecha += 1;
        }
        if (fimFecha - prox === tamanho) {
          achou = fimFecha;
          break;
        }
        busca = fimFecha;
      }
      if (achou !== -1) {
        fimCodigoInline.set(i, achou);
        i = achou - 1;
      } else {
        i = fimAbre - 1;
      }
      continue;
    }
    if (ch === '<') {
      uri.lastIndex = email.lastIndex = i;
      const endereco = uri.exec(texto);
      const correio = endereco ? null : email.exec(texto);
      if (endereco || (correio && correio[1].split('.').every((parte) =>
        /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(parte)))) {
        const fim = endereco ? uri.lastIndex : email.lastIndex;
        inicioAutolink.add(i);
        fimTokenAngular.set(i, fim);
        // I75: autolink conta como link interno para todo '[' ainda aberto (mesmo contrato de extrair).
        for (const ext of pilhaColchetes) ext.contemLink = true;
        i = fim - 1;
        continue;
      }
      const tag = analisarTagHtmlEm(texto, i);
      if (tag) {
        fimTokenAngular.set(i, tag.fim);
        i = tag.fim - 1;
        continue;
      }
    }
    if (ch === '!') {
      // '!' escapado nunca chega aqui (o escape acima pula o par inteiro).
      posExclamacaoLivre = i;
    } else if (ch === '[') {
      pilhaColchetes.push({ pos: i, ehImagem: posExclamacaoLivre === i - 1, contemLink: false });
    } else if (ch === ']' && pilhaColchetes.length > 0) {
      const abertura = pilhaColchetes.pop();
      const posAbre = abertura.pos;
      parColchete.set(posAbre, i);
      // I73: depois do ']' o CommonMark lê destino/título de link inline e rótulo de referência
      // completa como texto cru (sem código inline, tag ou autolink). Nenhum pareamento deste
      // pré-passe pode atravessar essa fronteira: o trecho cru é pulado por inteiro aqui.
      // I75: isso só vale quando este ']' fecha link/imagem de verdade. Um '[' cujo rótulo já
      // contém link ou autolink formado está desativado (§6.3: link não contém link; o interno
      // vence) e o que segue o ']' é texto comum, que precisa ser pareado normalmente. Imagem
      // não é desativada (link dentro de imagem e imagem dentro de link são permitidos).
      if (!abertura.ehImagem && abertura.contemLink) continue;
      const prox = i + 1;
      let formou = false;
      let fimPulo = -1;
      if (texto[prox] === '(') {
        const fimDest = consumirDestinoLinkParenteses(texto, prox);
        if (fimDest !== -1) {
          formou = true;
          fimPulo = fimDest - 1;
        }
      }
      if (!formou && texto[prox] === '[') {
        const posFechaRef = fimRotuloReferencia(texto, prox);
        if (posFechaRef !== -1 && ehRotuloReferenciaValido(texto, prox, posFechaRef)) {
          const ehColapsada = posFechaRef === prox + 1;
          const rotulo = ehColapsada ? texto.slice(posAbre + 1, i) : texto.slice(prox + 1, posFechaRef);
          const rotuloOk = ehColapsada ? ehRotuloReferenciaValido(texto, posAbre, i) : true;
          // Referência completa ou colapsada ([N][]) sem definição não forma link; o '[' seguinte
          // é então processado como colchete comum (inclusive um eventual `[](...)`).
          if (rotuloOk && temDefinicao(rotulo)) {
            formou = true;
            fimPulo = posFechaRef;
          }
        } else if (
          ehRotuloReferenciaValido(texto, posAbre, i) &&
          temDefinicao(texto.slice(posAbre + 1, i))
        ) {
          formou = true; // atalho: o '[' seguinte não é rótulo válido
        }
      } else if (
        !formou &&
        ehRotuloReferenciaValido(texto, posAbre, i) &&
        temDefinicao(texto.slice(posAbre + 1, i))
      ) {
        formou = true; // referência atalho
      }
      if (formou) {
        // Link formado desativa todos os '[' externos ainda abertos; imagem só propaga o link
        // que ela já contém (marcado quando o link interno se formou).
        if (!abertura.ehImagem) for (const ext of pilhaColchetes) ext.contemLink = true;
        if (fimPulo !== -1) i = fimPulo;
      }
    }
  }

  function temDefinicao(rotuloBruto) {
    return (
      definicoesReferencia instanceof Set &&
      definicoesReferencia.size > 0 &&
      definicoesReferencia.has(normalizarRotuloReferencia(rotuloBruto))
    );
  }

  function extrair(inicio, fim) {
    let out = '';
    let temLink = false;
    let i = inicio;
    while (i < fim) {
      const fimCod = fimCodigoInline.get(i);
      if (fimCod !== undefined && fimCod <= fim) {
        out += texto.slice(i, fimCod);
        i = fimCod;
        continue;
      }
      const fimToken = fimTokenAngular.get(i);
      if (fimToken !== undefined && fimToken <= fim) {
        if (inicioAutolink.has(i)) temLink = true;
        out += texto.slice(i, fimToken);
        i = fimToken;
        continue;
      }
      // Consome o mesmo par escapado da passagem que emparelhou os colchetes.
      if (texto[i] === '\\' && i + 1 < fim && ehPontuacaoAscii(texto[i + 1])) {
        out += texto.slice(i, i + 2);
        i += 2;
        continue;
      }
      const ehImagem = texto[i] === '!' && i + 1 < fim && texto[i + 1] === '[';
      const posAbre = ehImagem ? i + 1 : i;
      if (texto[posAbre] === '[') {
        const posFecha = parColchete.get(posAbre);
        if (posFecha !== undefined && posFecha < fim) {
          const proxPos = posFecha + 1;
          let fimTotal = proxPos;
          let ehLinkOuImg = false;
          let seguidoPorRotuloValido = false;

          if (proxPos < fim && texto[proxPos] === '(') {
            const fimDest = consumirDestinoLinkParenteses(texto, proxPos);
            if (fimDest !== -1 && fimDest <= fim) {
              ehLinkOuImg = true;
              fimTotal = fimDest;
            }
          }

          if (!ehLinkOuImg && proxPos < fim && texto[proxPos] === '[') {
            const posFechaRef = fimRotuloReferencia(texto, proxPos);
            if (
              posFechaRef !== -1 &&
              posFechaRef < fim &&
              ehRotuloReferenciaValido(texto, proxPos, posFechaRef)
            ) {
              seguidoPorRotuloValido = true;
              const ehColapsada = posFechaRef === proxPos + 1;
              if (ehColapsada) {
                if (
                  ehRotuloReferenciaValido(texto, posAbre, posFecha) &&
                  temDefinicao(texto.slice(posAbre + 1, posFecha))
                ) {
                  ehLinkOuImg = true;
                  fimTotal = posFechaRef + 1;
                }
              } else if (temDefinicao(texto.slice(proxPos + 1, posFechaRef))) {
                ehLinkOuImg = true;
                fimTotal = posFechaRef + 1;
              }
            }
          }

          if (
            !ehLinkOuImg &&
            !seguidoPorRotuloValido &&
            ehRotuloReferenciaValido(texto, posAbre, posFecha) &&
            temDefinicao(texto.slice(posAbre + 1, posFecha))
          ) {
            ehLinkOuImg = true;
            fimTotal = proxPos;
          }

          const resInterno = extrair(posAbre + 1, posFecha);
          // CommonMark (§6.3): links não podem conter outros links (o interno vence; externo vira texto literal).
          // Imagens podem estar dentro de links (sem setar contemLink) e podem conter links no alt (propagando contemLink).
          if (!ehImagem && resInterno.contemLink) {
            ehLinkOuImg = false;
          }
          if (ehLinkOuImg) {
            if (!ehImagem || resInterno.contemLink) {
              temLink = true;
            }
            if (marcarFronteira) {
              if (out.length > 0 && !/[\s\u001F]$/.test(out)) {
                out += '\u001F';
              }
              out += resInterno.texto;
              if (fimTotal < fim && !/\s/.test(texto[fimTotal])) {
                out += '\u001F';
              }
            } else {
              out += resInterno.texto;
            }
            i = fimTotal;
            continue;
          }

          if (resInterno.contemLink) {
            temLink = true;
          }
          out += `${ehImagem ? '![' : '['}${resInterno.texto}]`;
          i = proxPos;
          continue;
        }
      }
      out += texto[i];
      i += 1;
    }
    return { texto: out, contemLink: temLink };
  }

  return extrair(0, texto.length).texto;
}

function removerMarcadoresEnfaseHeading(texto) {
  let atual = tokenizarCodigoInline(texto)
    .map((seg) => {
      if (seg.tipo !== 'codigo') return seg.valor;
      let n = 0;
      while (n < seg.valor.length && seg.valor[n] === '`') {
        n += 1;
      }
      return seg.valor.slice(n, seg.valor.length - n);
    })
    .join('');

  let anterior;
  do {
    anterior = atual;
    atual = atual
      .replace(/\*+|~+/g, '')
      .replace(/(?<![\p{L}\p{N}])_+(?=\S)/gu, '')
      .replace(/(?<=\S)_+(?![\p{L}\p{N}])/gu, '');
  } while (atual !== anterior);

  return atual;
}

function normalizarTextoVisivelHeading(texto) {
  const semTags = removerTagsHtmlHeading(texto);
  const decodificado = decodificarEntidadesHtml(semTags)
    .replace(REGEX_ESPACOS_VISUAIS_FORA_S, ' ')
    .replace(/\p{Cf}/gu, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .normalize('NFC');
  return removerMarcadoresEnfaseHeading(decodificado).replace(/\s+/g, ' ').trim();
}

function analisarTituloHeading(texto, definicoesReferencia = null) {
  // Parse da gramática crua de links/imagens antes de remover tags HTML e decodificar entidades (I46/I47/I48):
  // destino angular (<x>) não vira tag HTML e entidades em destino/título não quebram o parse do link.
  const semLinks = reduzirLinksMarkdownHeading(texto, {
    marcarFronteira: false,
    definicoesReferencia,
  });
  const textoLimpo = normalizarTextoVisivelHeading(semLinks);
  let ehProximosPassos = REGEX_TEXTO_PROXIMOS_PASSOS.test(textoLimpo);
  if (!ehProximosPassos && texto.includes('[')) {
    const semLinksComFronteira = reduzirLinksMarkdownHeading(texto, {
      marcarFronteira: true,
      definicoesReferencia,
    });
    const textoComFronteira = normalizarTextoVisivelHeading(semLinksComFronteira);
    ehProximosPassos = REGEX_TEXTO_PROXIMOS_PASSOS.test(textoComFronteira);
  }
  return { textoLimpo, ehProximosPassos };
}

function normalizarTextoHeading(texto, definicoesReferencia = null) {
  return analisarTituloHeading(texto, definicoesReferencia).textoLimpo;
}

function consumirPrefixoCitacaoComColuna(texto, colInicial = 0) {
  let col = colInicial;
  let i = 0;
  while (i < texto.length) {
    if (texto[i] === ' ') {
      if (col - colInicial >= 3) break;
      col += 1;
      i += 1;
    } else if (texto[i] === '\t') {
      const proxCol = col + (4 - (col % 4));
      if (proxCol - colInicial > 3) break;
      col = proxCol;
      i += 1;
    } else {
      break;
    }
  }
  if (i >= texto.length || texto[i] !== '>') return null;
  i += 1;
  col += 1;
  if (i < texto.length) {
    if (texto[i] === ' ') {
      i += 1;
      col += 1;
      return { texto: texto.slice(i), col };
    }
    if (texto[i] === '\t') {
      const proxCol = col + (4 - (col % 4));
      const espacosRestantes = proxCol - col - 1;
      i += 1;
      col += 1;
      return {
        texto: ' '.repeat(espacosRestantes) + texto.slice(i),
        col,
      };
    }
  }
  return { texto: texto.slice(i), col };
}

function expandirIndentacaoInicial(texto, colInicial = 0) {
  let col = colInicial;
  let i = 0;
  let temTab = false;
  while (i < texto.length) {
    if (texto[i] === ' ') {
      col += 1;
      i += 1;
    } else if (texto[i] === '\t') {
      temTab = true;
      col += 4 - (col % 4);
      i += 1;
    } else {
      break;
    }
  }
  if (!temTab) return texto;
  return ' '.repeat(col - colInicial) + texto.slice(i);
}

function removerPrefixoCitacao(linha) {
  let atual = linha;
  let nivel = 0;
  let col = 0;
  while (true) {
    const res = consumirPrefixoCitacaoComColuna(atual, col);
    if (!res) break;
    nivel += 1;
    atual = res.texto;
    col = res.col;
  }
  return { nivel, texto: expandirIndentacaoInicial(atual, col), col };
}

function removerPrefixoCitacaoFlexivel(linha) {
  let atual = linha;
  while (true) {
    const match = /^[ \t]*>[ \t]?/.exec(atual);
    if (!match) break;
    atual = atual.slice(match[0].length);
  }
  return atual;
}

function consumirColunasIndentacao(
  texto,
  colunas,
  { exigirMinimo = false, colInicial = 0 } = {},
) {
  let col = colInicial;
  const colAlvo = colInicial + colunas;
  let i = 0;
  while (i < texto.length && col < colAlvo) {
    const ch = texto[i];
    if (ch === ' ') {
      col += 1;
      i += 1;
    } else if (ch === '\t') {
      const proxCol = col + (4 - (col % 4));
      i += 1;
      if (proxCol > colAlvo) {
        return {
          texto: ' '.repeat(proxCol - colAlvo) + texto.slice(i),
          atingiuMinimo: true,
          col: colAlvo,
        };
      }
      col = proxCol;
    } else {
      break;
    }
  }
  if (exigirMinimo && col < colAlvo) {
    return null;
  }
  return { texto: texto.slice(i), atingiuMinimo: col >= colAlvo, col };
}

function calcularIndentacaoLinha(linha, colInicial = 0) {
  let col = colInicial;
  for (let i = 0; i < linha.length; i += 1) {
    if (linha[i] === ' ') {
      col += 1;
    } else if (linha[i] === '\t') {
      col += 4 - (col % 4);
    } else {
      break;
    }
  }
  return col - colInicial;
}

function analisarContextoContainer(linha, colInicial = 0) {
  let atual = linha;
  let col = colInicial;
  const estrutura = [];
  let nivelCitacaoExterno = 0;
  let viuLista = false;
  let nivelLista = 0;
  let nivelCitacaoTotal = 0;

  while (true) {
    const resCit = consumirPrefixoCitacaoComColuna(atual, col);
    if (resCit) {
      estrutura.push({ tipo: 'citacao' });
      nivelCitacaoTotal += 1;
      if (!viuLista) {
        nivelCitacaoExterno += 1;
      }
      atual = resCit.texto;
      col = resCit.col;
      continue;
    }

    const atualExpandido = expandirIndentacaoInicial(atual, col);
    const matchLista = /^( {0,3})([-*+]|\d{1,9}[.)])(?:([ \t]+)|$)/.exec(atualExpandido);
    if (matchLista) {
      if (REGEX_THEMATIC_BREAK.test(atualExpandido)) {
        break;
      }
      const prefixo = matchLista[1];
      const marcador = matchLista[2];
      const espacosDepois = matchLista[3] ?? '';
      const indentPrefixo = prefixo.length;
      const baseCol = col + indentPrefixo + marcador.length;
      let largura = indentPrefixo + marcador.length + 1;
      let larguraEspacosConsumidos = 1;
      if (espacosDepois) {
        let colDepois = baseCol;
        for (let k = 0; k < espacosDepois.length; k += 1) {
          if (espacosDepois[k] === ' ') {
            colDepois += 1;
          } else if (espacosDepois[k] === '\t') {
            colDepois += 4 - (colDepois % 4);
          }
        }
        const larguraEspacos = colDepois - baseCol;
        if (larguraEspacos >= 5) {
          largura = indentPrefixo + marcador.length + 1;
          larguraEspacosConsumidos = 1;
        } else {
          largura = colDepois - col;
          larguraEspacosConsumidos = larguraEspacos;
        }
      }
      estrutura.push({ tipo: 'lista', largura });
      viuLista = true;
      nivelLista += 1;
      if (espacosDepois) {
        const baseLen = prefixo.length + marcador.length;
        const aposMarcador = atualExpandido.slice(baseLen);
        const resEsp = consumirColunasIndentacao(aposMarcador, larguraEspacosConsumidos, {
          colInicial: baseCol,
        });
        atual = resEsp.texto;
        col = resEsp.col;
      } else {
        atual = '';
        col += largura;
      }
      continue;
    }

    break;
  }

  return {
    estrutura,
    emContainer: estrutura.length > 0,
    nivelCitacaoExterno,
    nivelCitacaoTotal,
    nivelLista,
    texto: expandirIndentacaoInicial(atual, col),
    col,
  };
}

function removerContextoContinuacao(
  linha,
  estrutura,
  { exigirListaMinimo = false, exigirCitacao = false } = {},
) {
  let atual = linha;
  let col = 0;
  let correspondeuCitacao = true;
  let correspondeuLista = true;

  for (const frame of estrutura) {
    if (frame.tipo === 'citacao') {
      const resCit = consumirPrefixoCitacaoComColuna(atual, col);
      if (!resCit) {
        correspondeuCitacao = false;
        if (exigirCitacao) return null;
        break;
      }
      atual = resCit.texto;
      col = resCit.col;
    } else if (frame.tipo === 'lista') {
      const res = consumirColunasIndentacao(atual, frame.largura, {
        exigirMinimo: exigirListaMinimo,
        colInicial: col,
      });
      if (!res) {
        correspondeuLista = false;
        return null;
      }
      if (!res.atingiuMinimo) {
        correspondeuLista = false;
      }
      atual = res.texto;
      col = res.col;
    }
  }

  return {
    texto: expandirIndentacaoInicial(atual, col),
    col,
    correspondeuCitacao,
    correspondeuLista,
  };
}

function resolverContextoLinha(linha, pilhaAnterior) {
  let resto = linha;
  let col = 0;
  const prefixoAtivo = [];
  let temListaPendenteSemBranco = false;
  let faltouContainerPendente = false;

  for (let idx = 0; idx < pilhaAnterior.length; idx += 1) {
    const frame = pilhaAnterior[idx];
    if (frame.tipo === 'citacao') {
      const resCit = consumirPrefixoCitacaoComColuna(resto, col);
      if (!resCit) {
        if (!REGEX_BRANCO_ASCII.test(resto)) {
          faltouContainerPendente = true;
        }
        break;
      }
      resto = resCit.texto;
      col = resCit.col;
      prefixoAtivo.push({ tipo: 'citacao' });
    } else if (frame.tipo === 'lista') {
      if (REGEX_BRANCO_ASCII.test(resto)) {
        // Linha em branco dentro do nível da lista: mantém a lista aberta com viuLinhaEmBranco = true,
        // enquanto qualquer citação mais interna falhará no match '>' e será fechada.
        prefixoAtivo.push({ ...frame, viuLinhaEmBranco: true });
        continue;
      }
      const res = consumirColunasIndentacao(resto, frame.largura, {
        exigirMinimo: true,
        colInicial: col,
      });
      if (!res) {
        if (!frame.viuLinhaEmBranco) {
          temListaPendenteSemBranco = true;
        }
        faltouContainerPendente = true;
        break;
      }
      resto = res.texto;
      col = res.col;
      prefixoAtivo.push({ ...frame });
    }
  }

  const pendente = pilhaAnterior[prefixoAtivo.length];
  const textoPendente = expandirIndentacaoInicial(resto, col);
  // S-chefe (CommonMark 0.31.2 §5.1, regra de preguiça): a linha sem '>' só é continuação
  // preguiçosa se, com o '>' faltante restaurado, fosse texto de continuação de parágrafo. Se
  // houver lista aberta dentro da citação faltante e o marcador não alcançar o recuo do item,
  // no contrafactual o container casado é a citação (não o parágrafo) e o marcador abre lista
  // nova (§5.2 só restringe o início ≠ 1 quando interrompe parágrafo) — logo não é preguiçosa.
  // I77: as larguras das listas aninhadas são relativas à coluna do nível anterior, logo o
  // recuo precisa ser descontado nível a nível (acumulado), não comparado com cada largura
  // isolada: `> - - x` + `  2.` alcança o 1º item (2) mas não o 2º (2+2) e abre lista nova.
  // Uma citação interna também faltante não consome colunas do texto da linha.
  const recuoPendente = /^ */.exec(textoPendente)[0].length;
  let listaDentroDeCitacaoFaltante = false;
  if (pendente?.tipo === 'citacao') {
    let recuoRestante = recuoPendente;
    for (const frame of pilhaAnterior.slice(prefixoAtivo.length + 1)) {
      if (frame.tipo !== 'lista') continue;
      if (recuoRestante < frame.largura) {
        listaDentroDeCitacaoFaltante = true;
        break;
      }
      recuoRestante -= frame.largura;
    }
  }
  const itemNoNivelLista =
    (pendente?.tipo === 'lista' || listaDentroDeCitacaoFaltante) &&
    REGEX_MARCADOR_LISTA.test(textoPendente);
  return {
    prefixoAtivo,
    itemNoNivelLista,
    resto,
    col,
    temListaPendenteSemBranco,
    faltouContainerPendente,
  };
}

function analisarRestoContainer({ resto, col, itemNoNivelLista }, emParagrafo) {
  // Só o primeiro nível sem prefixo pode receber outro item (inclusive de nova lista). Se faltou
  // uma citação, a lista dentro dela não autoriza abrir outra lista fora.
  const texto = expandirIndentacaoInicial(resto, col);
  if (
    emParagrafo && !itemNoNivelLista &&
    REGEX_MARCADOR_LISTA.test(texto) &&
    !ehMarcadorListaInterrompendoParagrafo(texto)
  ) {
    return { estrutura: [], texto, col, nivelLista: 0 };
  }
  return analisarContextoContainer(resto, col);
}

function marcarListasComBranco(estrutura) {
  return estrutura.map((frame) =>
    frame.tipo === 'lista'
      ? { ...frame, viuLinhaEmBranco: true }
      : { tipo: 'citacao' },
  );
}

function detectarInicioItemLista(linha) {
  const match = /^( {0,3})([-*+]|\d{1,9}[.)])(?:([ \t]+)|$)/.exec(linha);
  if (!match) return null;
  const prefixo = match[1];
  const marcador = match[2];
  const espacosDepois = match[3] ?? '';
  const baseCol = prefixo.length + marcador.length;
  if (!espacosDepois) {
    return { indentConteudo: baseCol + 1 };
  }
  let col = baseCol;
  for (let i = 0; i < espacosDepois.length; i += 1) {
    if (espacosDepois[i] === ' ') {
      col += 1;
    } else if (espacosDepois[i] === '\t') {
      col += 4 - (col % 4);
    }
  }
  const larguraEspacos = col - baseCol;
  const indentConteudo = larguraEspacos >= 5 ? baseCol + 1 : col;
  return { indentConteudo };
}

function obterTipoSublinhadoSetextContainer(linhasOriginaisSemComentario, indice, estrutura) {
  const linhaOriginal = linhasOriginaisSemComentario[indice];
  if (!linhaOriginal) return null;
  const cont = removerContextoContinuacao(linhaOriginal, estrutura, {
    exigirListaMinimo: true,
    exigirCitacao: true,
  });
  if (!cont) return null;
  if (!REGEX_SUBLINHADO_SETEXT.test(cont.texto)) return null;
  return aparaBrancoAscii(cont.texto)[0] === '=' ? '===' : '---';
}

function ehInicioParagrafoSetext(textoLinha) {
  if (!textoLinha || REGEX_BRANCO_ASCII.test(textoLinha)) return false;
  if (/^(?: {4,}|\t)/.test(textoLinha)) return false;
  // I78: `#`+NBSP não é ATX e NBSP inicial não é recuo — a linha é parágrafo (pode virar setext).
  const aparada = aparaBrancoAscii(textoLinha);
  if (/^#{1,6}(?:[ \t]|$)/.test(aparada)) return false;
  if (/^>/.test(aparada)) return false;
  if (REGEX_MARCADOR_LISTA.test(aparada)) return false;
  if (REGEX_THEMATIC_BREAK.test(textoLinha)) return false;
  return true;
}

function ehContinuacaoParagrafoSetext(textoLinha) {
  if (!textoLinha || REGEX_BRANCO_ASCII.test(textoLinha)) return false;
  const aparada = aparaBrancoAscii(textoLinha);
  if (/^ {0,3}#{1,6}(?:[ \t]|$)/.test(textoLinha)) return false;
  if (/^ {0,3}>/.test(textoLinha)) return false;
  if (ehMarcadorListaInterrompendoParagrafo(textoLinha)) return false;
  if (/^ {0,3}(?:`{3,}[^`]*$|~{3,})/.test(textoLinha)) return false;
  if (/^\[[ xX]?\](?:[ \t]|$)/.test(aparada)) return false;
  return true;
}

function encontrarHeadingsHtml(
  linhas,
  indice,
  estruturaBase = [],
  { fonte, ignorarCodigoIndentado = false, definicoesReferencia = null } = {},
) {
  let linhaSemBase = linhas[indice];
  let colBase = 0;
  let estruturaEfetivaBase = [];
  if (estruturaBase.length > 0) {
    const contBase = removerContextoContinuacao(linhas[indice], estruturaBase, {
      exigirListaMinimo: true,
      exigirCitacao: true,
    });
    if (contBase) {
      linhaSemBase = contBase.texto;
      colBase = contBase.col;
      estruturaEfetivaBase = estruturaBase;
    }
  }
  const ctxInicial = analisarContextoContainer(linhaSemBase, colBase);
  const estrutura = [...estruturaEfetivaBase, ...ctxInicial.estrutura];
  const emContainer = estrutura.length > 0;
  const nivelCitacaoTotal = estrutura.filter((frame) => frame.tipo === 'citacao').length;
  const textoLinhaInicial = ctxInicial.texto;
  if (ignorarCodigoIndentado && /^ {4,}/.test(textoLinhaInicial)) {
    return [];
  }
  const encontrados = [];
  let linhaAtual = indice;
  let posAtual = 0;

  const obterLinhaNoContexto = (j) => {
    if (j === indice) {
      return { texto: textoLinhaInicial, correspondeuCitacao: true, correspondeuLista: true };
    }
    if (linhas[j] === null) {
      return { texto: '', correspondeuCitacao: true, correspondeuLista: true };
    }
    return removerContextoContinuacao(linhas[j], estrutura, {
      exigirListaMinimo: false,
      exigirCitacao: false,
    });
  };

  // I79/I89/I90: sem continuação preguiçosa no tipo 6. Toda linha exige o prefixo
  // completo do container. O texto oculto nunca entra no título.
  const interrompeHtml = (j, texto) => {
    if (linhas[j] !== null && REGEX_BRANCO_ASCII.test(texto)) return true;
    return removerContextoContinuacao(fonte[j], estrutura, {
      exigirListaMinimo: true,
      exigirCitacao: true,
    }) === null;
  };

  const tentarConsumirFimTagFecho = (linhaFecho, colAposNome) => {
    let k = linhaFecho;
    let c = colAposNome;
    while (k < linhas.length) {
      const { texto: tk } = obterLinhaNoContexto(k);
      if (k > linhaFecho && interrompeHtml(k, tk)) {
        return null;
      }
      while (c < tk.length) {
        const ch = tk[c];
        if (ch === ' ' || ch === '\t') {
          c += 1;
          continue;
        }
        if (ch === '>') {
          return { fimIndice: k, fimCol: c + 1 };
        }
        return null;
      }
      k += 1;
      c = 0;
    }
    return null;
  };

  const encontrarFimTagInlineMultilinha = (linhaInicio, posAbre) => {
    const infoInicial = obterLinhaNoContexto(linhaInicio);
    const textoInicio = infoInicial.texto;
    if (posAbre + 1 >= textoInicio.length) return null;

    let k = linhaInicio;
    let c = posAbre + 1;

    if (textoInicio[c] === '/') {
      c += 1;
      if (c >= textoInicio.length || !ehLetraAscii(textoInicio[c])) return null;
      while (c < textoInicio.length && ehCharNomeTagAscii(textoInicio[c])) c += 1;
      while (k < linhas.length) {
        const infoK = obterLinhaNoContexto(k);
        const tk = infoK.texto;
        if (k > linhaInicio) {
          if (interrompeHtml(k, tk)) return null;
          if (!infoK.correspondeuCitacao && /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(tk)) {
            return null;
          }
        }
        while (c < tk.length) {
          const ch = tk[c];
          if (ch === ' ' || ch === '\t') {
            c += 1;
            continue;
          }
          if (ch === '>') {
            return { fimIndice: k, fimCol: c };
          }
          return null;
        }
        k += 1;
        c = 0;
      }
      return null;
    }

    if (!ehLetraAscii(textoInicio[c])) return null;
    while (c < textoInicio.length && ehCharNomeTagAscii(textoInicio[c])) c += 1;
    let estado = 'pos-nome';

    while (k < linhas.length) {
      const infoK = obterLinhaNoContexto(k);
      const tk = infoK.texto;
      if (k > linhaInicio) {
        if (interrompeHtml(k, tk)) return null;
        if (!infoK.correspondeuCitacao && /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(tk)) {
          return null;
        }
      }

      while (c < tk.length) {
        const ch = tk[c];
        if (estado === 'valor-aspas-duplas') {
          if (ch === '"') estado = 'apos-valor-aspas';
          c += 1;
          continue;
        }
        if (estado === 'valor-aspas-simples') {
          if (ch === "'") estado = 'apos-valor-aspas';
          c += 1;
          continue;
        }
        if (estado === 'apos-barra') {
          if (ch === '>') return { fimIndice: k, fimCol: c };
          return null;
        }
        if (estado === 'pos-nome') {
          if (ch === '>') return { fimIndice: k, fimCol: c };
          if (ch === '/') {
            estado = 'apos-barra';
            c += 1;
            continue;
          }
          if (ch === ' ' || ch === '\t') {
            estado = 'antes-attr';
            c += 1;
            continue;
          }
          return null;
        }
        if (estado === 'antes-attr') {
          if (ch === ' ' || ch === '\t') {
            c += 1;
            continue;
          }
          if (ch === '>') return { fimIndice: k, fimCol: c };
          if (ch === '/') {
            estado = 'apos-barra';
            c += 1;
            continue;
          }
          if (ehInicioNomeAttrAscii(ch)) {
            estado = 'nome-attr';
            c += 1;
            continue;
          }
          return null;
        }
        if (estado === 'nome-attr') {
          if (ehCharNomeAttrAscii(ch)) {
            c += 1;
            continue;
          }
          if (ch === ' ' || ch === '\t') {
            estado = 'apos-nome-attr';
            c += 1;
            continue;
          }
          if (ch === '=') {
            estado = 'antes-valor';
            c += 1;
            continue;
          }
          if (ch === '>') return { fimIndice: k, fimCol: c };
          if (ch === '/') {
            estado = 'apos-barra';
            c += 1;
            continue;
          }
          return null;
        }
        if (estado === 'apos-nome-attr') {
          if (ch === ' ' || ch === '\t') {
            c += 1;
            continue;
          }
          if (ch === '=') {
            estado = 'antes-valor';
            c += 1;
            continue;
          }
          if (ch === '>') return { fimIndice: k, fimCol: c };
          if (ch === '/') {
            estado = 'apos-barra';
            c += 1;
            continue;
          }
          if (ehInicioNomeAttrAscii(ch)) {
            estado = 'nome-attr';
            c += 1;
            continue;
          }
          return null;
        }
        if (estado === 'antes-valor') {
          if (ch === ' ' || ch === '\t') {
            c += 1;
            continue;
          }
          if (ch === '"') {
            estado = 'valor-aspas-duplas';
            c += 1;
            continue;
          }
          if (ch === "'") {
            estado = 'valor-aspas-simples';
            c += 1;
            continue;
          }
          if (!'"\'=<>`'.includes(ch)) {
            estado = 'valor-sem-aspas';
            c += 1;
            continue;
          }
          return null;
        }
        if (estado === 'valor-sem-aspas') {
          if (ch === '>') return { fimIndice: k, fimCol: c };
          if (ch === ' ' || ch === '\t') {
            estado = 'antes-attr';
            c += 1;
            continue;
          }
          if ('"\'=<>`'.includes(ch)) return null;
          c += 1;
          continue;
        }
        if (estado === 'apos-valor-aspas') {
          if (ch === '>') return { fimIndice: k, fimCol: c };
          if (ch === '/') {
            estado = 'apos-barra';
            c += 1;
            continue;
          }
          if (ch === ' ' || ch === '\t') {
            estado = 'antes-attr';
            c += 1;
            continue;
          }
          return null;
        }
      }

      // Fim da linha: aspas continuam abertas na próxima linha; demais estados transitam como espaço.
      if (estado === 'apos-barra') return null;
      if (estado === 'pos-nome' || estado === 'apos-valor-aspas' || estado === 'valor-sem-aspas') {
        estado = 'antes-attr';
      } else if (estado === 'nome-attr') {
        estado = 'apos-nome-attr';
      }
      k += 1;
      c = 0;
    }

    return null;
  };

  while (linhaAtual < linhas.length) {
    const textoLinhaAtual = obterLinhaNoContexto(linhaAtual).texto;
    if (posAtual >= textoLinhaAtual.length) {
      break;
    }

    const trechoRestante = textoLinhaAtual.slice(posAtual);
    const segmentos = tokenizarCodigoInline(trechoRestante);
    let achouAbertura = null;

    for (const seg of segmentos) {
      if (seg.tipo !== 'texto') continue;
      // I78: nome de tag termina em espaço/tab/fim de linha, '/' ou '>' (CommonMark §6.6);
      // `<h2\u00a0>` não é <h2>.
      const regexAbre = /<h([1-6])(?=$|[ \t\r\n/>])/gi;
      const matchAbre = regexAbre.exec(seg.valor);
      if (matchAbre) {
        achouAbertura = {
          posInicioTag: posAtual + seg.inicio + matchAbre.index,
          nivel: Number(matchAbre[1]),
        };
        break;
      }
    }

    if (!achouAbertura) {
      break;
    }

    const { posInicioTag, nivel } = achouAbertura;
    const linhaInicioHeading = linhaAtual;

    // Procura o '>' de fechamento da tag de abertura <hN ... >, respeitando gramática de atributos HTML
    // (incl. '/' em valor sem aspas — I42 — e valores entre aspas multilinha — I43). No HTML5, <h1>–<h6>
    // não são elementos void: '/>' em <h2/>, <h2 /> ou <h2 class="a"/> é ignorado e abre heading normal.
    let linhaTag = linhaInicioHeading;
    let colBusca = posInicioTag + 3;
    let estadoTag = 'pos-nome';
    let posFechaTag = -1;

    while (linhaTag < linhas.length) {
      const textoAtual = obterLinhaNoContexto(linhaTag).texto;
      if (linhaTag > linhaInicioHeading && interrompeHtml(linhaTag, textoAtual)) {
        break;
      }
      for (let c = colBusca; c < textoAtual.length; c += 1) {
        const ch = textoAtual[c];
        if (estadoTag === 'valor-aspas-duplas') {
          if (ch === '"') estadoTag = 'apos-valor-aspas';
          continue;
        }
        if (estadoTag === 'valor-aspas-simples') {
          if (ch === "'") estadoTag = 'apos-valor-aspas';
          continue;
        }
        if (estadoTag === 'apos-barra') {
          if (ch === '>') {
            posFechaTag = c;
            break;
          }
          if (ch === ' ' || ch === '\t') {
            estadoTag = 'espaco';
          } else if (ch !== '/') {
            estadoTag = 'nome-attr';
          }
          continue;
        }
        if (estadoTag === 'valor-sem-aspas') {
          if (ch === '>') {
            posFechaTag = c;
            break;
          }
          if (ch === ' ' || ch === '\t') {
            estadoTag = 'espaco';
          }
          continue;
        }
        if (estadoTag === 'antes-valor') {
          if (ch === ' ' || ch === '\t') continue;
          if (ch === '"') {
            estadoTag = 'valor-aspas-duplas';
          } else if (ch === "'") {
            estadoTag = 'valor-aspas-simples';
          } else if (ch === '>') {
            posFechaTag = c;
            break;
          } else {
            estadoTag = 'valor-sem-aspas';
          }
          continue;
        }
        if (ch === '>') {
          posFechaTag = c;
          break;
        }
        if (estadoTag === 'pos-nome' || estadoTag === 'espaco' || estadoTag === 'apos-valor-aspas') {
          if (ch === '/') {
            estadoTag = 'apos-barra';
          } else if (ch === ' ' || ch === '\t') {
            estadoTag = 'espaco';
          } else {
            estadoTag = 'nome-attr';
          }
        } else if (estadoTag === 'nome-attr') {
          if (ch === '=') {
            estadoTag = 'antes-valor';
          } else if (ch === ' ' || ch === '\t') {
            estadoTag = 'apos-nome-attr';
          }
        } else if (estadoTag === 'apos-nome-attr') {
          if (ch === '=') {
            estadoTag = 'antes-valor';
          } else if (ch === '/') {
            estadoTag = 'apos-barra';
          } else if (ch !== ' ' && ch !== '\t') {
            estadoTag = 'nome-attr';
          }
        }
      }
      if (posFechaTag !== -1) break;
      if (estadoTag === 'nome-attr') {
        estadoTag = 'apos-nome-attr';
      } else if (
        estadoTag === 'pos-nome' ||
        estadoTag === 'apos-valor-aspas' ||
        estadoTag === 'valor-sem-aspas' ||
        estadoTag === 'apos-barra'
      ) {
        estadoTag = 'espaco';
      }
      linhaTag += 1;
      colBusca = 0;
    }

    if (posFechaTag === -1) {
      posAtual = posInicioTag + 3;
      continue;
    }

    const ehInicioConteudo =
      linhaInicioHeading === indice && /^ {0,3}$/.test(textoLinhaInicial.slice(0, posInicioTag));
    const ehInicioLinha = !emContainer && ehInicioConteudo;
    let fimIndice = linhaTag;
    let fimCol = posFechaTag + 1;
    let conteudo = '';

    {
      const textoLinhaTag = obterLinhaNoContexto(linhaTag).texto;
      const partes = [];
      const partesSemFecha = [];
      let achouFechamento = false;
      let ultimoIndice = linhaTag;
      let fimColFecha = textoLinhaTag.length;
      let ultimoSemFecha = linhaTag;
      let pararSemFecha = false;

      for (let j = linhaTag; j < linhas.length; j += 1) {
        let infoLinha = obterLinhaNoContexto(j);
        let textoJ = infoLinha.texto;
        if (j > linhaTag) {
          if (interrompeHtml(j, textoJ)) break;
          if (!infoLinha.correspondeuCitacao && /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(textoJ)) {
            break;
          }
        }

        let inicioCol = j === linhaTag ? posFechaTag + 1 : 0;
        let encerrouNaLinha = false;

        for (let c = inicioCol; c < textoJ.length; c += 1) {
          if (textoJ[c] !== '<') continue;
          const sub = textoJ.slice(c);
          const matchFechaH = /^<\/h[1-6](?=$|[ \t\r\n>])/i.exec(sub);
          if (matchFechaH) {
            const fecho = tentarConsumirFimTagFecho(j, c + matchFechaH[0].length);
            if (fecho) {
              partes.push(textoJ.slice(inicioCol, c));
              ultimoIndice = fecho.fimIndice;
              fimColFecha = fecho.fimCol;
              achouFechamento = true;
              encerrouNaLinha = true;
              break;
            }
          } else if (/^<h[1-6](?=$|[ \t\r\n/>])/i.test(sub)) {
            // Nova abertura <hM> encerra implicitamente o heading anterior sem consumir o novo <hM>.
            partes.push(textoJ.slice(inicioCol, c));
            ultimoIndice = j;
            fimColFecha = c;
            achouFechamento = true;
            encerrouNaLinha = true;
            break;
          } else if (c + 1 < textoJ.length && (ehLetraAscii(textoJ[c + 1]) || textoJ[c + 1] === '/')) {
            // Salta tag inline completa (single-line ou multilinha, respeitando aspas de atributo — I39/I43)
            // para não fechar <hN> em '</h2>'/'<hN>' dentro de atributo; se a tag não fechar (aspas abertas),
            // não salta (fail-closed contra engolir o próximo <hN>).
            const fimInline = encontrarFimTagInlineMultilinha(j, c);
            if (fimInline) {
              if (fimInline.fimIndice > j) {
                partes.push(textoJ.slice(inicioCol));
                for (let m = j + 1; m < fimInline.fimIndice; m += 1) {
                  partes.push(obterLinhaNoContexto(m).texto);
                }
                j = fimInline.fimIndice;
                infoLinha = obterLinhaNoContexto(j);
                textoJ = infoLinha.texto;
                inicioCol = 0;
              }
              c = fimInline.fimCol;
            }
          }
        }

        if (encerrouNaLinha) {
          break;
        }

        const trechoLinha = textoJ.slice(inicioCol);
        partes.push(trechoLinha);
        ultimoIndice = j;
        if (j > linhaTag && !pararSemFecha) {
          if (/^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(textoJ)) {
            pararSemFecha = true;
          } else {
            partesSemFecha.push(textoJ);
            ultimoSemFecha = j;
          }
        }
      }

      const restoTag = textoLinhaTag.slice(posFechaTag + 1);
      if (achouFechamento) {
        conteudo = partes.join(' ');
        fimIndice = ultimoIndice;
        fimCol = fimColFecha;
      } else if (restoTag.trim() === '' && partesSemFecha.length > 0) {
        conteudo = partesSemFecha.join(' ');
        fimIndice = ultimoSemFecha;
        fimCol = obterLinhaNoContexto(ultimoSemFecha).texto.length;
      } else {
        conteudo = restoTag;
        fimIndice = linhaTag;
        fimCol = textoLinhaTag.length;
      }
    }

    const { textoLimpo, ehProximosPassos } = analisarTituloHeading(conteudo, definicoesReferencia);
    const rotulo =
      fimIndice === linhaInicioHeading
        ? linhas[linhaInicioHeading].trim()
        : `${linhas[linhaInicioHeading].trim()} ${textoLimpo}`.trim();

    encontrados.push({
      nivel,
      textoLimpo,
      ehProximosPassos,
      rotulo,
      fimIndice,
      ehInicioConteudo,
      ehInicioLinha,
      emCitacao: nivelCitacaoTotal > 0,
      emContainer,
    });

    linhaAtual = fimIndice;
    posAtual = fimCol;
  }

  return encontrados;
}

// I86/I87: o recuo da abertura é relativo ao container que a linha mantém.
// A sobra após o fecho não muda o tipo do bloco. Dentro de HTML tipo 6,
// encontrarHeadingsHtml continua lendo a sobra visível.
function classificarComentario(original, visivel, estrutura, fechaMultilinha) {
  if (fechaMultilinha) return 'bloco';
  if (visivel === original || visivel === '') return null;
  const { resto, col } = resolverContextoLinha(original, estrutura);
  const { texto, nivelLista } = analisarContextoContainer(resto, col);
  // Um marcador novo continua visível para a validação de passos.
  if (nivelLista > 0 && visivel !== null) return null;
  if (/^ {0,3}<!--/.test(texto)) return 'bloco';
  if (visivel === null) return /^ {4,}<!--/.test(texto) ? 'inline' : 'bloco';
  return null;
}

function detectarSetext(
  linhas,
  linhasOriginaisSemComentario,
  indice,
  { fonte, fechosComentarioMultilinha, linhasDefinicao, incluirLista = false, estruturaBase = [], definicoesReferencia = null } = {},
) {
  let estrutura = [];
  let textoInicial = '';
  if (linhasDefinicao.has(indice)) return null;

  if (estruturaBase.length > 0) {
    const contBase = removerContextoContinuacao(linhas[indice], estruturaBase, {
      exigirListaMinimo: true,
      exigirCitacao: true,
    });
    if (!contBase) return null;
    const ctxInterno = analisarContextoContainer(contBase.texto, contBase.col);
    if (ctxInterno.nivelLista > 0 && !incluirLista) {
      return null;
    }
    estrutura = [...estruturaBase, ...ctxInterno.estrutura];
    textoInicial = ctxInterno.texto;
  } else {
    const ctx = analisarContextoContainer(linhas[indice], 0);
    if (ctx.nivelLista > 0 && !incluirLista) {
      return null;
    }
    estrutura = ctx.estrutura;
    textoInicial = ctx.texto;
  }

  const emLista = estrutura.some((frame) => frame.tipo === 'lista');
  const emCitacao = estrutura.some((frame) => frame.tipo === 'citacao');
  const emContainer = estrutura.length > 0;

  if (!ehInicioParagrafoSetext(textoInicial)) return null;

  const linhasTexto = [aparaBrancoAscii(textoInicial)];
  let temLinhaCampoPasso = REGEX_LINHA_COM_CAMPO_PASSO.test(linhasTexto[0]);

  for (let j = indice + 1; j < linhas.length; j += 1) {
    // Um comentário tipo 2 interrompe o parágrafo antes do sublinhado.
    if (linhasDefinicao.has(j)) break;
    const comentario = classificarComentario(
      fonte[j], linhas[j], estrutura, fechosComentarioMultilinha.has(j),
    );
    if (comentario === 'bloco') break;
    if (comentario === 'inline') continue;
    const tipoSublinhado = obterTipoSublinhadoSetextContainer(
      linhasOriginaisSemComentario,
      j,
      estrutura,
    );
    if (tipoSublinhado) {
      const textoBruto = linhasTexto.join(' ');
      const { textoLimpo, ehProximosPassos } = analisarTituloHeading(
        linhasTexto.join('\n'),
        definicoesReferencia,
      );
      // Evita que linha de passo malformada com dono:/prazo: seja engolida como título setext de outra seção.
      if (!ehProximosPassos && temLinhaCampoPasso) {
        return null;
      }
      return {
        tipoSublinhado,
        textoBruto,
        textoLimpo,
        ehProximosPassos,
        fimIndice: j,
        emCitacao,
        emLista,
        emContainer,
      };
    }

    const cont = removerContextoContinuacao(linhas[j], estrutura, {
      exigirListaMinimo: false,
      exigirCitacao: false,
    });
    if (!cont) {
      break;
    }
    const textoProx = cont.texto;
    // Heading HTML no início do conteúdo OU heading HTML contendo "Próximos passos" (I36) interrompe o setext;
    // preserva heading HTML inline vazio/de outra seção (ex.: I-H-setext-cont "Próximos\npassos <h6></h6>\n===").
    if (
      encontrarHeadingsHtml(linhas, j, estrutura, { fonte, definicoesReferencia }).some(
        (h) => h.ehInicioConteudo || h.ehProximosPassos,
      )
    ) {
      break;
    }
    const origProx = linhasOriginaisSemComentario[j];
    if (origProx) {
      const origCont = removerContextoContinuacao(origProx, estrutura, {
        exigirListaMinimo: false,
        exigirCitacao: false,
      });
      if (origCont && REGEX_THEMATIC_BREAK.test(origCont.texto)) {
        break;
      }
    }
    if (!ehContinuacaoParagrafoSetext(textoProx)) {
      break;
    }
    const trecho = aparaBrancoAscii(textoProx);
    linhasTexto.push(trecho);
    if (REGEX_LINHA_COM_CAMPO_PASSO.test(trecho)) {
      temLinhaCampoPasso = true;
    }
  }

  return null;
}

export function parsePadrao(markdown) {
  if (typeof markdown !== 'string') {
    throw new TypeError('markdown deve ser uma string.');
  }

  const fonte = markdown.replace(/\r\n?/g, '\n').split('\n');
  // A coleta controla suas próprias cercas e precisa dos delimitadores HTML brutos.
  const { definicoesReferencia, linhasDefinicao, continuacoesDefinicao } =
    extrairDefinicoesReferencia(fonte);
  const {
    linhas,
    linhasOriginaisSemComentario,
    fechosComentarioMultilinha,
    blocoCodigoAberto,
    cercasIndentadas,
    comentarioHtmlAberto,
    comentariosHtmlInlineAbertos,
  } = extrairLinhasForaDeCodigo(fonte, linhasDefinicao);
  const textoForaDeCodigo = linhas.join('\n');

  const matchesReavaliacao = [
    ...textoForaDeCodigo.matchAll(/^\s*(?:\*\*)?Reavalia[cç][aã]o(?:\*\*)?\s*:\s*(.*)$/gim),
  ];
  const contagemReavaliacao = matchesReavaliacao.length;
  const reavaliacaoRaw = matchesReavaliacao[0] ? matchesReavaliacao[0][1].trim() : '';
  const reavaliacao = reavaliacaoRaw || null;

  const matchesCadencia = [
    ...textoForaDeCodigo.matchAll(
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

  let emReleituraValida = false;
  let temReleitura = false;
  let contagemSecaoReleitura = 0;
  let itemListaReleitura = null;
  for (let i = 0; i < linhas.length; i += 1) {
    if (continuacoesDefinicao.has(i)) continue;
    const baseRel = itemListaReleitura
      ? [{ tipo: 'lista', largura: itemListaReleitura.indentConteudo }]
      : [];
    const comentario = classificarComentario(
      fonte[i], linhas[i], baseRel, fechosComentarioMultilinha.has(i),
    );
    if (comentario === 'inline') continue;
    const ocultada = comentario === 'bloco';
    const linha = ocultada || linhasDefinicao.has(i) ? fonte[i] : linhas[i];
    // I78: linha só com NBSP/U+2003/FF não é branca e `\u00a0## Releitura` é parágrafo, não seção.
    const aparada = aparaBrancoAscii(linha);
    if (aparada === '') {
      if (itemListaReleitura) {
        itemListaReleitura.viuLinhaEmBranco = true;
      }
      continue;
    }
    const { nivel: nivelCitacao, texto: textoSemCitacao } = removerPrefixoCitacao(linha);
    const emCitacao = nivelCitacao > 0;
    if (itemListaReleitura && (itemListaReleitura.viuLinhaEmBranco || ocultada || linhasDefinicao.has(i))) {
      if (emCitacao || calcularIndentacaoLinha(linha) < itemListaReleitura.indentConteudo) {
        itemListaReleitura = null;
      }
    }
    // I85: só o marcador da primeira linha da definição estabelece o item.
    // Tanto a definição quanto o comentário interrompem a continuação preguiçosa.
    if (ocultada || linhasDefinicao.has(i)) {
      const inicio = linhasDefinicao.has(i) && !emCitacao && detectarInicioItemLista(linha);
      if (inicio) {
        itemListaReleitura = { indentConteudo: inicio.indentConteudo, viuLinhaEmBranco: true };
      } else if (itemListaReleitura) {
        itemListaReleitura.viuLinhaEmBranco = true;
      }
      continue;
    }
    const recuo = calcularIndentacaoLinha(linha);
    const noItem = !emCitacao && itemListaReleitura !== null && recuo >= itemListaReleitura.indentConteudo;
    const recuoRelativo = noItem ? recuo - itemListaReleitura.indentConteudo : recuo;

    if (!emCitacao && recuoRelativo < 4 && REGEX_SECAO_RELEITURA_GERAL.test(aparada)) {
      contagemSecaoReleitura += 1;
      emReleituraValida = REGEX_SECAO_RELEITURA_EXATA.test(aparada);
      itemListaReleitura = null;
      continue;
    }
    const matchAtxRel = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/.exec(textoSemCitacao);
    if (matchAtxRel) {
      const nivelAtxRel = matchAtxRel[1].length;
      if (noItem) {
        itemListaReleitura.viuLinhaEmBranco = true;
      } else if (!emCitacao) {
        itemListaReleitura = null;
        if (emReleituraValida && nivelAtxRel <= 2) {
          emReleituraValida = false;
        }
      }
      continue;
    }
    const headingsHtml = encontrarHeadingsHtml(linhas, i, baseRel, { fonte, ignorarCodigoIndentado: true });
    const primeiroTopoHtml = headingsHtml.find((h) => h.ehInicioLinha || (noItem && h.ehInicioConteudo));
    if (primeiroTopoHtml) {
      if (noItem) {
        itemListaReleitura.viuLinhaEmBranco = true;
      } else {
        itemListaReleitura = null;
        if (emReleituraValida && primeiroTopoHtml.nivel <= 2) {
          emReleituraValida = false;
        }
      }
      i = Math.max(...headingsHtml.map((h) => h.fimIndice));
      continue;
    }
    const linhaOrigRel = linhasOriginaisSemComentario[i];
    if (linhaOrigRel) {
      const { nivel: nivelOrig, texto: textoOrig } = removerPrefixoCitacao(linhaOrigRel);
      if (nivelOrig === 0 && REGEX_THEMATIC_BREAK.test(textoOrig)) {
        const dentroDeItemIndentado =
          itemListaReleitura !== null &&
          calcularIndentacaoLinha(linhaOrigRel) >= itemListaReleitura.indentConteudo;
        if (dentroDeItemIndentado) {
          itemListaReleitura.viuLinhaEmBranco = true;
        } else {
          itemListaReleitura = null;
        }
        continue;
      }
    }
    const emContinuacaoPreguicosaRel =
      !emCitacao && itemListaReleitura !== null && !itemListaReleitura.viuLinhaEmBranco;
    if (!emContinuacaoPreguicosaRel) {
      const setextRel = detectarSetext(linhas, linhasOriginaisSemComentario, i, {
        fonte,
        fechosComentarioMultilinha,
        incluirLista: false,
        estruturaBase: noItem ? baseRel : [],
        linhasDefinicao,
      });
      if (setextRel) {
        const dentroDeItemIndentado =
          !emCitacao &&
          itemListaReleitura !== null &&
          itemListaReleitura.viuLinhaEmBranco &&
          calcularIndentacaoLinha(linha) >= itemListaReleitura.indentConteudo;
        if (!setextRel.emContainer && !dentroDeItemIndentado) {
          itemListaReleitura = null;
          if (emReleituraValida) {
            emReleituraValida = false;
          }
        }
        i = setextRel.fimIndice;
        continue;
      }
    }
    if (!emCitacao) {
      const inicioItemRel = detectarInicioItemLista(linha);
      if (inicioItemRel) {
        itemListaReleitura = {
          indentConteudo: inicioItemRel.indentConteudo,
          viuLinhaEmBranco: false,
        };
      }
    }
    if (emReleituraValida && !emCitacao && REGEX_ITEM_RELEITURA_RELER.test(linha)) {
      temReleitura = true;
    }
  }

  const passos = [];
  const passosMalformados = [];
  const secoesProximosPassosInvalidas = [];
  let emProximosPassos = false;
  let contagemSecaoProximosPassos = 0;
  let pilhaContainers = [];
  let emParagrafo = false;

  for (let i = 0; i < linhas.length; i += 1) {
    // I76: continuação de definição multilinha (destino ou título em aspas/parênteses) pertence à
    // definição aberta na linha inicial — que já fixou pilhaContainers como na coleta e não abriu
    // parágrafo. Não abre/fecha container nem vira heading, item de lista ou passo próprio.
    if (continuacoesDefinicao.has(i)) continue;
    const comentario = classificarComentario(
      fonte[i], linhas[i], pilhaContainers, fechosComentarioMultilinha.has(i),
    );
    if (comentario === 'inline') continue;
    if (comentario === 'bloco') {
      // A sobra não inicia parágrafo, mas um passo visível ainda precisa ser validado.
      if (emProximosPassos && linhas[i] !== null) coletarPasso(linhas[i], linhas[i].trim());
      pilhaContainers = resolverContextoLinha(fonte[i], pilhaContainers).prefixoAtivo;
      emParagrafo = false;
      continue;
    }
    const linha = linhasDefinicao.has(i) ? fonte[i] : linhas[i];
    const aparada = linha.trim();
    const resPilha = resolverContextoLinha(linha, pilhaContainers);

    if (REGEX_BRANCO_ASCII.test(resPilha.resto)) {
      pilhaContainers = resPilha.prefixoAtivo;
      emParagrafo = false;
      continue;
    }

    const ctxResto = analisarRestoContainer(resPilha, emParagrafo);
    const estruturaLinha = [
      ...resPilha.prefixoAtivo,
      ...ctxResto.estrutura.map((frame) =>
        frame.tipo === 'lista'
          ? { ...frame, viuLinhaEmBranco: false }
          : { tipo: 'citacao' },
      ),
    ];
    const textoLinha = ctxResto.texto;
    const emContainerLinha = estruturaLinha.length > 0;
    const abriuNovoContainer = ctxResto.estrutura.length > 0;
    const emContinuacaoPreguicosa =
      emParagrafo && !abriuNovoContainer && resPilha.faltouContainerPendente;
    const podeSerCodigoIndentado = !emParagrafo || abriuNovoContainer;

    // Só o prefixo da definição inicial estabelece o contexto da próxima linha.
    if (linhasDefinicao.has(i)) {
      pilhaContainers = estruturaLinha;
      emParagrafo = false;
      continue;
    }

    // 1) ATX headings (fora ou dentro de citação, item de lista ou continuação indentada relativa ao container;
    //    normaliza links/imagens, tags HTML válidas, entidades, espaços visuais/invisíveis, NFD e ênfase).
    const matchAtx = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/.exec(textoLinha);
    if (matchAtx) {
      const nivelAtx = matchAtx[1].length;
      const tituloAtx = (matchAtx[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim();
      const { ehProximosPassos } = analisarTituloHeading(tituloAtx, definicoesReferencia);

      if (ehProximosPassos) {
        contagemSecaoProximosPassos += 1;
        if (emContainerLinha || !REGEX_SECAO_PROXIMOS_PASSOS.test(aparada)) {
          secoesProximosPassosInvalidas.push(aparada);
        }
        emProximosPassos = true;
        pilhaContainers = emContainerLinha ? marcarListasComBranco(estruturaLinha) : [];
        emParagrafo = false;
        continue;
      }

      if (!emContainerLinha) {
        pilhaContainers = [];
        emParagrafo = false;
        // Encerra a seção atual ao encontrar outra seção de nível 1 ou 2, sem impedir coleta de seções duplicadas adiante.
        if (emProximosPassos && nivelAtx <= 2) {
          emProximosPassos = false;
        }
        continue;
      }

      // ATX de outra seção dentro de container: não fecha a seção atual; se abriu marcador de lista dentro de
      // Próximos passos (ex.: "- ## Notas"), cai para a etapa 6 como passo malformado.
      if (!(emProximosPassos && ctxResto.nivelLista > 0)) {
        pilhaContainers = marcarListasComBranco(estruturaLinha);
        emParagrafo = false;
        continue;
      }
    }

    // 2) HTML headings (<h1>–<h6> em qualquer posição fora de código inline/indentado, incl. atributos/corpo multilinha,
    //    '>' em linha própria, <hN/> não-void, consecutivos, fecho divergente/multilinha, entidades, links e contexto lista/citação).
    const headingsHtml = encontrarHeadingsHtml(linhas, i, resPilha.prefixoAtivo, {
      fonte,
      ignorarCodigoIndentado: podeSerCodigoIndentado,
      definicoesReferencia,
    });
    if (headingsHtml.length > 0) {
      const headingsProximosPassos = headingsHtml.filter((h) => h.ehProximosPassos);
      if (headingsProximosPassos.length > 0) {
        for (const h of headingsProximosPassos) {
          contagemSecaoProximosPassos += 1;
          secoesProximosPassosInvalidas.push(h.rotulo);
        }
        emProximosPassos = true;
        pilhaContainers = emContainerLinha ? marcarListasComBranco(estruturaLinha) : [];
        emParagrafo = false;
        i = Math.max(...headingsHtml.map((h) => h.fimIndice));
        continue;
      }

      const primeiroTopo = headingsHtml.find((h) => h.ehInicioLinha && !h.emContainer);
      if (primeiroTopo) {
        pilhaContainers = [];
        emParagrafo = false;
        if (emProximosPassos && primeiroTopo.nivel <= 2) {
          emProximosPassos = false;
        }
        i = Math.max(...headingsHtml.map((h) => h.fimIndice));
        continue;
      }

      if (
        emContainerLinha &&
        !(emProximosPassos && ctxResto.nivelLista > 0) &&
        headingsHtml.some((h) => h.ehInicioConteudo)
      ) {
        pilhaContainers = marcarListasComBranco(estruturaLinha);
        emParagrafo = false;
        i = Math.max(...headingsHtml.map((h) => h.fimIndice));
        continue;
      }
    }

    // 3) Thematic break real (não fabricado por comentário) encerra container ativo somente quando fora do recuo do container.
    const linhaOriginalSemCom = linhasOriginaisSemComentario[i];
    if (linhaOriginalSemCom) {
      const contOrig =
        resPilha.prefixoAtivo.length > 0
          ? removerContextoContinuacao(linhaOriginalSemCom, resPilha.prefixoAtivo, {
              exigirListaMinimo: true,
              exigirCitacao: true,
            })
          : { texto: linhaOriginalSemCom };
      if (contOrig && REGEX_THEMATIC_BREAK.test(contOrig.texto)) {
        if (resPilha.prefixoAtivo.length > 0) {
          pilhaContainers = marcarListasComBranco(resPilha.prefixoAtivo);
        } else {
          pilhaContainers = [];
        }
        emParagrafo = false;
        continue;
      }
    }

    // 4) Setext headings (single-line e multilinha, inclusive em contexto lista/citação e continuações com recuo relativo;
    //    nunca fecha seção em continuação preguiçosa nem dentro de container).
    if (!emContinuacaoPreguicosa) {
      const setext = detectarSetext(linhas, linhasOriginaisSemComentario, i, {
        fonte,
        fechosComentarioMultilinha,
        incluirLista: true,
        linhasDefinicao,
        estruturaBase: resPilha.prefixoAtivo,
        definicoesReferencia,
      });
      if (setext) {
        if (setext.ehProximosPassos) {
          contagemSecaoProximosPassos += 1;
          secoesProximosPassosInvalidas.push(`${setext.textoBruto} (${setext.tipoSublinhado})`);
          emProximosPassos = true;
          pilhaContainers = setext.emContainer ? marcarListasComBranco(estruturaLinha) : [];
          emParagrafo = false;
          i = setext.fimIndice;
          continue;
        }
        if (!setext.emContainer) {
          pilhaContainers = [];
          emParagrafo = false;
          if (emProximosPassos) {
            emProximosPassos = false;
          }
          i = setext.fimIndice;
          continue;
        }
        if (!(emProximosPassos && abriuNovoContainer)) {
          pilhaContainers = marcarListasComBranco(estruturaLinha);
          emParagrafo = false;
          i = setext.fimIndice;
          continue;
        }
      }
    }

    // 5) Atualiza pilha de containers ativos (citação/lista com recuo relativo e continuação preguiçosa com ou sem '>' — I49/I55).
    if (emContinuacaoPreguicosa) {
      // Mantém pilhaContainers intacta (preserva citação/lista aberta através de continuação preguiçosa, com ou sem marcador '>').
    } else if (emContainerLinha) {
      pilhaContainers = estruturaLinha;
    } else {
      pilhaContainers = [];
    }
    emParagrafo =
      !REGEX_BRANCO_ASCII.test(textoLinha) &&
      !(podeSerCodigoIndentado && /^ {4,}/.test(textoLinha));

    if (!emProximosPassos) continue;

    coletarPasso(linha, aparada);
  }

  function coletarPasso(linha, aparada) {
    // Coleta passos (inclusive sob citação quando seção em citação/lista foi aberta) e linhas malformadas.
    const linhaItem = /^[ \t]*>/.test(linha) ? removerPrefixoCitacaoFlexivel(linha) : linha;
    const matchItem = /^[ \t]*-[ \t]+\[([ xX])\][ \t]+(\S.*)$/.exec(linhaItem);
    if (!matchItem) {
      if (
        /^\s*(?:(?:[-*+]|\d+[.)])(?:\s|\[|$)|\[[ xX]?\](?:\s|$))/.test(linhaItem) ||
        REGEX_LINHA_COM_CAMPO_PASSO.test(linhaItem)
      ) {
        passosMalformados.push(aparada);
      }
      return;
    }

    const concluido = matchItem[1].toLowerCase() === 'x';
    const conteudo = matchItem[2].trim();
    const segmentos = conteudo.split(
      /\s*(?:—|--|–)\s*(?=[*_`~]*(?:dono|prazo)[*_`~]*\s*:)|\s+-\s+(?=[*_`~]*(?:dono|prazo)[*_`~]*\s*:)/i,
    );

    const partesTexto = [];
    let dono = null;
    let prazo = null;
    let contagemDonoSeg = 0;
    let contagemPrazoSeg = 0;

    for (const segmento of segmentos) {
      const campoSegmento = extrairRotuloCampoSegmento(segmento);
      if (campoSegmento?.campo === 'dono') {
        contagemDonoSeg += 1;
        dono = campoSegmento.valor;
      } else if (campoSegmento?.campo === 'prazo') {
        contagemPrazoSeg += 1;
        prazo = campoSegmento.valor;
      } else if (segmento.trim()) {
        partesTexto.push(segmento.trim());
      }
    }

    const matchesDonoInline = conteudo.match(REGEX_DONO_INLINE)?.length ?? 0;
    const matchesPrazoInline = conteudo.match(REGEX_PRAZO_INLINE)?.length ?? 0;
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
    secoesProximosPassosInvalidas,
    contagemReavaliacao,
    contagemCadencia,
    contagemSecaoReleitura,
    contagemSecaoProximosPassos,
    blocoCodigoAberto,
    cercasIndentadas,
    comentarioHtmlAberto,
    comentariosHtmlInlineAbertos,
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

  if (dados.blocoCodigoAberto === true) {
    registrar(
      'bloco-codigo-aberto',
      'Bloco de código cercado (``` ou ~~~) aberto na coluna 0 sem fechamento até o fim do documento.',
    );
  }

  if (Array.isArray(dados.cercasIndentadas) && dados.cercasIndentadas.length > 0) {
    for (const linhaCerca of dados.cercasIndentadas) {
      registrar(
        'cerca-indentada',
        `Cerca de código indentada não é permitida (use cercas apenas na coluna 0): "${String(linhaCerca).trim()}".`,
      );
    }
  } else if (dados.cercaIndentada === true) {
    registrar(
      'cerca-indentada',
      'Cerca de código indentada não é permitida (use cercas apenas na coluna 0).',
    );
  }

  if (dados.comentarioHtmlAberto === true) {
    registrar(
      'comentario-html-aberto',
      'Comentário HTML (<!--) aberto sem fechamento (-->) até o fim do documento.',
    );
  }

  if (
    Array.isArray(dados.comentariosHtmlInlineAbertos) &&
    dados.comentariosHtmlInlineAbertos.length > 0
  ) {
    for (const linhaCom of dados.comentariosHtmlInlineAbertos) {
      registrar(
        'comentario-html-inline-aberto',
        `Comentário HTML inline (<!--) sem fechamento (-->) na mesma linha não é permitido (bloco multilinha só abre com ^ {0,3}<!--): "${String(linhaCom).trim()}".`,
      );
    }
  } else if (dados.comentarioHtmlInlineAberto === true) {
    registrar(
      'comentario-html-inline-aberto',
      'Comentário HTML inline (<!--) sem fechamento (-->) na mesma linha não é permitido (bloco multilinha só abre com ^ {0,3}<!--).',
    );
  }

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

  if (Array.isArray(dados.secoesProximosPassosInvalidas)) {
    for (const tituloInvalido of dados.secoesProximosPassosInvalidas) {
      registrar(
        'secao-malformada',
        `Título inválido para seção de próximos passos (use exatamente "## Próximos passos"): "${String(tituloInvalido)}".`,
      );
    }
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
        const donoSemMarkdown = normalizarDono(donoLimpo);
        const donoNormalizado = donoSemMarkdown.toLowerCase();
        const { chave: chavePlaceholder, ehTemplateAngular } =
          analisarPlaceholderDono(donoSemMarkdown);
        const donoParaMultiplo = normalizarDonoParaMultiplo(donoSemMarkdown);
        if (
          !donoSemMarkdown ||
          !chavePlaceholder ||
          ehTemplateAngular ||
          DONOS_PLACEHOLDER.has(donoNormalizado) ||
          DONOS_PLACEHOLDER.has(chavePlaceholder) ||
          !REGEX_TEM_LETRA.test(donoSemMarkdown)
        ) {
          registrar(
            'passo-sem-dono',
            `${rotulo} possui dono inválido ou genérico/placeholder ("${donoLimpo}"); informe um único responsável nominal com letras.`,
          );
        } else if (REGEX_DONO_MULTIPLO.test(donoParaMultiplo)) {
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
    if (
      (Array.isArray(dados.cercasIndentadas) && dados.cercasIndentadas.length > 0) ||
      dados.cercaIndentada === true
    ) {
      throw new Error(
        'Cerca de código indentada detectada no padrão operacional (cerca-indentada); use cercas apenas na coluna 0.',
      );
    }
    if (dados.blocoCodigoAberto === true) {
      throw new Error(
        'Bloco de código cercado aberto sem fechamento no padrão operacional (bloco-codigo-aberto).',
      );
    }
    if (dados.comentarioHtmlAberto === true) {
      throw new Error(
        'Comentário HTML aberto sem fechamento no padrão operacional (comentario-html-aberto).',
      );
    }
    if (
      (Array.isArray(dados.comentariosHtmlInlineAbertos) &&
        dados.comentariosHtmlInlineAbertos.length > 0) ||
      dados.comentarioHtmlInlineAberto === true
    ) {
      throw new Error(
        'Comentário HTML inline aberto sem fechamento na mesma linha no padrão operacional (comentario-html-inline-aberto).',
      );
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

/**
 * Reconcilia filas operacionais contra issues/PRs de forma pura (sem I/O).
 * Por compatibilidade da API pura, `snapshot.agora` omitido (`undefined`) usa `Date.now()`;
 * já a CLI fora de `--simulacao` exige `snapshot.agora` presente e instante válido antes de lock/escrita.
 */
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

function criarPendenciaDestinoDivergente(detalheCustom = null) {
  return {
    codigo: 'persistencia-destino-divergente',
    severidade: 'erro',
    ref: null,
    detalhe:
      detalheCustom ??
      'Estado real do destino (--aplicar) não verificado ou divergente das filas do snapshot.',
    correcao:
      'Inspecionar o arquivo de destino de --aplicar, gerar novo snapshot consistente e reexecutar a reconciliação.',
  };
}

function criarPendenciaDestinoNaoPersistido(detalheCustom = null) {
  return {
    codigo: 'persistencia-destino-nao-criado',
    severidade: 'erro',
    ref: null,
    detalhe:
      detalheCustom ??
      'Destino de --aplicar inexistente não foi criado devido a falha de gravação (ausência de persistência).',
    correcao:
      'Corrigir a falha de escrita/permissão no destino de --aplicar e reexecutar a reconciliação para criar o arquivo de filas.',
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

  const destinoDivergente =
    typeof opcoes.destinoDivergente === 'boolean'
      ? opcoes.destinoDivergente
      : ehCombinado && typeof entrada.destinoDivergente === 'boolean'
        ? entrada.destinoDivergente
        : typeof relatorio.destinoDivergente === 'boolean'
          ? relatorio.destinoDivergente
          : false;

  const destinoNaoPersistido =
    typeof opcoes.destinoNaoPersistido === 'boolean'
      ? opcoes.destinoNaoPersistido
      : ehCombinado && typeof entrada.destinoNaoPersistido === 'boolean'
        ? entrada.destinoNaoPersistido
        : typeof relatorio.destinoNaoPersistido === 'boolean'
          ? relatorio.destinoNaoPersistido
          : false;

  let pendenciasEfetivas = pendencias;
  if (pendenciasEfetivas !== null) {
    pendenciasEfetivas = [...pendenciasEfetivas];
    if (
      destinoDivergente &&
      !pendenciasEfetivas.some((p) => p?.codigo === 'persistencia-destino-divergente')
    ) {
      pendenciasEfetivas.push(criarPendenciaDestinoDivergente());
    }
    if (
      destinoNaoPersistido &&
      !pendenciasEfetivas.some((p) => p?.codigo === 'persistencia-destino-nao-criado')
    ) {
      pendenciasEfetivas.push(criarPendenciaDestinoNaoPersistido());
    }
  }

  const okAntes = typeof relatorio.okAntes === 'boolean' ? relatorio.okAntes : relatorio.ok;
  const okDepoisBruto =
    ehCombinado && typeof entrada.okDepois === 'boolean'
      ? entrada.okDepois
      : typeof relatorio.okDepois === 'boolean'
        ? relatorio.okDepois
        : pendenciasEfetivas !== null
          ? pendenciasEfetivas.length === 0
          : null;
  const okDepois = destinoDivergente || destinoNaoPersistido ? false : okDepoisBruto;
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

  const tipoErroExplicito =
    typeof opcoes.tipoErro === 'string' && opcoes.tipoErro
      ? opcoes.tipoErro
      : ehCombinado && typeof entrada.tipoErro === 'string' && entrada.tipoErro
        ? entrada.tipoErro
        : typeof relatorio.tipoErro === 'string' && relatorio.tipoErro
          ? relatorio.tipoErro
          : null;

  const simulacao =
    typeof opcoes.simulacao === 'boolean'
      ? opcoes.simulacao
      : ehCombinado && typeof entrada.simulacao === 'boolean'
        ? entrada.simulacao
        : typeof relatorio.simulacao === 'boolean'
          ? relatorio.simulacao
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
    ...(simulacao !== null ? [`- Simulação: ${simulacao ? 'sim' : 'não'}`] : []),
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

  if (destinoDivergente) {
    linhas.push('- Estado real do destino (--aplicar): não verificado/divergente');
  } else if (destinoNaoPersistido) {
    linhas.push(
      '- Estado real do destino (--aplicar): inexistente (criação falhou; ausência de persistência)',
    );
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
    const tipoErroEfetivo =
      tipoErroExplicito ?? (gravacoes?.estado ? 'erro-pos-gravacao' : 'erro-gravacao');
    let statusGravacao;
    let rotuloErro;
    if (tipoErroEfetivo === 'erro-pos-gravacao') {
      statusGravacao =
        gravacoes?.filas && gravacoes?.estado
          ? 'gravado com erro pós-gravação'
          : gravacoes?.estado
            ? 'estado gravado com erro pós-gravação'
            : gravacoes?.filas
              ? 'sucesso parcial (filas gravadas; erro pós-gravação)'
              : 'erro pós-gravação';
      rotuloErro = 'Erro pós-gravação';
    } else if (tipoErroEfetivo === 'erro-leitura-destino') {
      statusGravacao = 'recusada pré-gravação (erro de leitura)';
      rotuloErro = 'Erro de leitura pré-gravação';
    } else if (tipoErroEfetivo === 'recusa-pre-gravacao') {
      statusGravacao = 'recusada pré-gravação';
      rotuloErro = 'Recusa pré-gravação';
    } else if (tipoErroEfetivo === 'erro-liberacao-lock') {
      statusGravacao = 'erro ao liberar lock';
      rotuloErro = 'Erro ao liberar lock';
    } else {
      statusGravacao =
        gravacoes?.filas && !gravacoes?.estado
          ? 'sucesso parcial (filas gravadas; falha ao gravar estado)'
          : 'falha';
      rotuloErro = 'Erro de gravação';
    }
    linhas.push(`- Status de gravação: ${statusGravacao}`);
    linhas.push(`- ${rotuloErro}: ${erroGravacao}`);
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
  if (pendenciasEfetivas !== null) {
    linhas.push(`- Pendências bloqueantes: ${pendenciasEfetivas.length}`);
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

  if (pendenciasEfetivas !== null) {
    linhas.push('', '## Pendências bloqueantes', '');
    if (pendenciasEfetivas.length === 0) {
      linhas.push('- Nenhuma pendência bloqueante.');
    } else {
      for (const pend of pendenciasEfetivas) {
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
    writeFile: (caminho, conteudo, opcoes = {}) => {
      mkdirSync(path.dirname(caminho), { recursive: true });
      writeFileSync(caminho, conteudo, { encoding: 'utf8', ...opcoes });
    },
    openExclusive: (caminho) => {
      mkdirSync(path.dirname(caminho), { recursive: true });
      return openSync(caminho, 'wx');
    },
    writeFd: (fd, conteudo) => {
      const buf = Buffer.from(conteudo, 'utf8');
      let offset = 0;
      while (offset < buf.length) {
        const escrito = writeSync(fd, buf, offset, buf.length - offset);
        if (escrito <= 0) {
          throw new Error('Falha ao escrever conteúdo completo no descritor de arquivo.');
        }
        offset += escrito;
      }
    },
    closeFd: (fd) => {
      closeSync(fd);
    },
    rename: (origem, destino) => renameSync(origem, destino),
    unlink: (caminho) => unlinkSync(caminho),
    lstat: (caminho) => lstatSync(caminho),
    stat: (caminho) => statSync(caminho),
    readlink: (caminho) => readlinkSync(caminho),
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
      'Uso: padrao-operacional.mjs reconciliar <snapshot.json> [--padrao <caminho>] [--estado <caminho>] [--aplicar <caminho-filas.json>] [--simulacao]';
    let caminhoSnapshot = null;
    let caminhoPadrao = null;
    let caminhoEstado = null;
    let caminhoAplicar = null;
    let simulacao = false;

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
      } else if (arg === '--simulacao') {
        simulacao = true;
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
      if (simulacao && (caminhoAplicar || caminhoEstado)) {
        throw new Error('Flag --simulacao não pode ser combinada com --aplicar ou --estado.');
      }

      const relogioMs = resolverRelogioOperacionalMs(io.agora);
      const relogioIso = new Date(relogioMs).toISOString();

      // A CLI sempre lê o padrão operacional; documento ilegível ou inválido falha sem fallback silencioso.
      const caminhoPadraoEfetivo = caminhoPadrao ?? CAMINHO_PADRAO_DEFAULT;

      // Antes de qualquer lock ou escrita, rejeita colisão física (canônico, symlink inclusive pendente e hardlink dev+ino).
      const inspecionarCaminho = (nome, caminho) => {
        const canonico = resolverCaminhoCanonico(caminho, io);
        const { identidade, nlink } = obterInfoFisica(caminho, io);
        return {
          nome,
          caminho,
          canonico,
          identidade,
          nlink,
        };
      };

      const entradasCaminho = [
        inspecionarCaminho('snapshot', caminhoSnapshot),
        inspecionarCaminho('--padrao', caminhoPadraoEfetivo),
      ];
      const saidasCaminho = [];
      let saidaAplicar = null;
      let saidaEstado = null;
      if (caminhoAplicar) {
        saidaAplicar = inspecionarCaminho('--aplicar', caminhoAplicar);
        saidasCaminho.push(saidaAplicar);
      }
      if (caminhoEstado) {
        saidaEstado = inspecionarCaminho('--estado', caminhoEstado);
        saidasCaminho.push(saidaEstado);
      }
      const destinoAplicar = saidaAplicar ? saidaAplicar.canonico : null;
      const destinoEstado = saidaEstado ? saidaEstado.canonico : null;

      if (saidasCaminho.length === 2 && caminhosColidem(saidasCaminho[0], saidasCaminho[1])) {
        throw new Error(
          `Colisão de caminhos: --aplicar e --estado apontam para o mesmo arquivo físico (${saidasCaminho[0].canonico}).`,
        );
      }
      for (const saida of saidasCaminho) {
        for (const entrada of entradasCaminho) {
          if (caminhosColidem(saida, entrada)) {
            throw new Error(
              `Colisão de caminhos: ${saida.nome} não pode apontar para o mesmo arquivo físico de ${entrada.nome} (${saida.canonico}).`,
            );
          }
        }
      }

      // Lock, leitura, temporário e rename operam sempre no destino canônico resolvido (<canonico>.lock).
      const locksPlanejados = saidasCaminho.map((saida) =>
        inspecionarCaminho(`lock de ${saida.nome}`, `${saida.canonico}.lock`),
      );
      if (locksPlanejados.length === 2 && caminhosColidem(locksPlanejados[0], locksPlanejados[1])) {
        throw new Error(
          `Colisão de caminhos: locks de --aplicar e --estado apontam para o mesmo arquivo físico (${locksPlanejados[0].canonico}).`,
        );
      }
      for (const lockInfo of locksPlanejados) {
        for (const alvo of [...entradasCaminho, ...saidasCaminho]) {
          if (caminhosColidem(lockInfo, alvo)) {
            throw new Error(
              `Colisão de caminhos: ${lockInfo.nome} não pode colidir com ${alvo.nome} (${lockInfo.canonico}).`,
            );
          }
        }
      }

      // Recusa destino de persistência com hardlinks múltiplos (nlink > 1) quando stat expõe nlink.
      for (const saida of saidasCaminho) {
        if (saida.nlink !== null && saida.nlink > 1) {
          throw new Error(
            `Destino com múltiplos hardlinks recusado (${saida.nome}: ${saida.canonico}, nlink=${saida.nlink}): hardlinks não compartilham lock por caminho canônico e seriam desvinculados pelo rename atômico.`,
          );
        }
      }

      const snapshot = JSON.parse(io.readFile(caminhoSnapshot));
      const markdownPadrao = io.readFile(caminhoPadraoEfetivo);

      // Valida padrão operacional exclusivamente pelo relógio operacional (nunca por snapshot.agora).
      const validacaoPadrao = validarPadrao(markdownPadrao, { hoje: new Date(relogioMs) });
      if (!validacaoPadrao.ok) {
        const resumoProblemas = validacaoPadrao.problemas
          .map((p) => `${p.codigo}: ${p.detalhe}`)
          .join('; ');
        throw new Error(`Padrão operacional inválido (${caminhoPadraoEfetivo}): ${resumoProblemas}`);
      }

      validarEstruturaSnapshot(snapshot);
      const { cadenciaHoras } = resolverCadenciaDetalhada(snapshot, markdownPadrao);

      // Fora de --simulacao, snapshot.agora é obrigatório e deve ser instante válido antes de qualquer lock ou escrita.
      // Em --simulacao, snapshot.agora === null equivale a omitido (usa relógio operacional).
      if (
        !simulacao &&
        (snapshot.agora === undefined || snapshot.agora === null || snapshot.agora === '')
      ) {
        throw new Error(
          'Snapshot inválido: campo "agora" é obrigatório fora de --simulacao (informe instante ISO-8601 completo com data, hora e offset).',
        );
      }
      const agoraOmitidoEmSimulacao =
        simulacao && (snapshot.agora === undefined || snapshot.agora === null);
      if (!agoraOmitidoEmSimulacao && snapshot.agora !== undefined) {
        const snapshotAgoraMs = parseInstanteMs(snapshot.agora);
        if (snapshotAgoraMs === null) {
          throw new Error(`Snapshot inválido: "agora" inválido (${String(snapshot.agora)}).`);
        }
        if (snapshotAgoraMs - relogioMs > TOLERANCIA_FUTURO_SNAPSHOT_MS) {
          throw new Error(
            `Snapshot inválido: "agora" (${new Date(snapshotAgoraMs).toISOString()}) está mais de 5 minutos no futuro em relação ao relógio operacional (${relogioIso}); persistência recusada.`,
          );
        }
        if (!simulacao && relogioMs - snapshotAgoraMs > cadenciaHoras * MS_POR_HORA) {
          throw new Error(
            `Snapshot expirado: "agora" (${new Date(snapshotAgoraMs).toISOString()}) é mais velho que a cadência efetiva (${cadenciaHoras}h) em relação ao relógio operacional (${relogioIso}); use --simulacao para análise histórica sem persistência.`,
          );
        }
      }

      const locksOrdenados = [...locksPlanejados].sort((a, b) =>
        a.canonico.localeCompare(b.canonico),
      );
      const locksAdquiridos = [];
      const gravacoes = { filas: false, estado: false };
      let erroGravacao = null;
      let tipoErro = null;
      let destinoDivergente = false;
      let destinoAplicarInexistente = false;
      let destinoNaoPersistido = false;
      let erroLiberacaoLock = null;
      let erroInterno = null;
      let resultado = null;

      const usarOpenExclusivo =
        typeof ioOverrides.openExclusive === 'function' ||
        (typeof ioOverrides.writeFile !== 'function' && typeof io.openExclusive === 'function');

      try {
        const conteudoLock = `${JSON.stringify({ pid: process.pid, criadoEm: relogioIso })}\n`;
        for (const lockInfo of locksOrdenados) {
          // Separa abertura exclusiva da escrita de conteúdo: só registra em locksAdquiridos após abrir com sucesso.
          if (usarOpenExclusivo) {
            let fd;
            try {
              fd = io.openExclusive(lockInfo.caminho);
            } catch (erro) {
              if (erro?.code === 'EEXIST') {
                throw new Error(
                  `Lock exclusivo já existente (${lockInfo.caminho}); execução recusada sem escrever.`,
                );
              }
              throw new Error(
                `Falha ao adquirir lock exclusivo (${lockInfo.caminho}): ${erro.message}`,
              );
            }
            locksAdquiridos.push(lockInfo.caminho);
            let erroEscritaLock = null;
            try {
              io.writeFd(fd, conteudoLock);
            } catch (erro) {
              erroEscritaLock = erro;
            } finally {
              try {
                io.closeFd(fd);
              } catch (erroClose) {
                if (!erroEscritaLock) {
                  erroEscritaLock = erroClose;
                }
              }
            }
            if (erroEscritaLock) {
              throw new Error(
                `Falha ao adquirir lock exclusivo (${lockInfo.caminho}): ${erroEscritaLock.message}`,
              );
            }
          } else {
            try {
              io.writeFile(lockInfo.caminho, '', { flag: 'wx' });
            } catch (erro) {
              if (erro?.code === 'EEXIST') {
                throw new Error(
                  `Lock exclusivo já existente (${lockInfo.caminho}); execução recusada sem escrever.`,
                );
              }
              throw new Error(
                `Falha ao adquirir lock exclusivo (${lockInfo.caminho}): ${erro.message}`,
              );
            }
            locksAdquiridos.push(lockInfo.caminho);
            try {
              io.writeFile(lockInfo.caminho, conteudoLock, { flag: 'w' });
            } catch (erro) {
              throw new Error(
                `Falha ao adquirir lock exclusivo (${lockInfo.caminho}): ${erro.message}`,
              );
            }
          }
        }

        // --estado existente é sempre lido (no destino canônico) e validado sob lock no esquema estrito {ultimaReconciliacaoEm}.
        let estadoLido = null;
        let estadoExistenteMs = null;
        let estadoExistenteIso = null;
        if (destinoEstado) {
          let conteudoEstado = null;
          try {
            conteudoEstado = io.readFile(destinoEstado);
          } catch (erro) {
            if (erro && erro.code === 'ENOENT') {
              conteudoEstado = null;
            } else {
              throw erro;
            }
          }
          if (conteudoEstado !== null && conteudoEstado !== undefined) {
            let parsedEstado;
            try {
              parsedEstado = JSON.parse(conteudoEstado);
            } catch (erroJson) {
              throw new Error(
                `Arquivo de estado inválido (${destinoEstado}): JSON malformado (${erroJson.message}).`,
              );
            }
            const estadoValidado = validarEsquemaEstado(parsedEstado, destinoEstado);
            estadoLido = parsedEstado;
            estadoExistenteMs = estadoValidado.ms;
            estadoExistenteIso = estadoValidado.iso;
          }
        }

        const ultimaEfetiva =
          snapshot.ultimaReconciliacaoEm === undefined && estadoLido
            ? estadoLido.ultimaReconciliacaoEm
            : snapshot.ultimaReconciliacaoEm;
        const agoraReconciliacao = simulacao ? (snapshot.agora ?? relogioIso) : relogioIso;

        const snapshotEfetivo = {
          ...snapshot,
          ...(ultimaEfetiva !== undefined ? { ultimaReconciliacaoEm: ultimaEfetiva } : {}),
          agora: agoraReconciliacao,
        };

        resultado = reconciliarECorrigir(snapshotEfetivo, {
          padrao: markdownPadrao,
          aplicar: false,
        });

        // Se --aplicar aponta para destino existente, exige igualdade profunda no destino canônico; divergência emite relatório com erro, okDepois=false e zero persistência.
        if (destinoAplicar) {
          let conteudoDestino = null;
          try {
            conteudoDestino = io.readFile(destinoAplicar);
          } catch (erro) {
            if (erro && erro.code === 'ENOENT') {
              conteudoDestino = null;
              destinoAplicarInexistente = true;
            } else {
              destinoDivergente = true;
              tipoErro = 'erro-leitura-destino';
              erroGravacao = `Falha ao ler destino de --aplicar (${destinoAplicar}): ${erro.message}`;
              io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
            }
          }
          if (!erroGravacao && conteudoDestino !== null && conteudoDestino !== undefined) {
            let parsedDestino;
            try {
              parsedDestino = JSON.parse(conteudoDestino);
            } catch (erroJson) {
              destinoDivergente = true;
              tipoErro = 'recusa-pre-gravacao';
              erroGravacao = `Destino de --aplicar (${destinoAplicar}) contém JSON inválido: ${erroJson.message}`;
              io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
            }
            if (!erroGravacao) {
              const filasEsperadas = {
                issues: snapshotEfetivo.filas.issues,
                merges: snapshotEfetivo.filas.merges,
              };
              if (!saoProfundamenteIguais(parsedDestino, filasEsperadas)) {
                destinoDivergente = true;
                tipoErro = 'recusa-pre-gravacao';
                erroGravacao = `Destino de --aplicar (${destinoAplicar}) diverge das filas do snapshot; recusa sobrescrever sem novo snapshot.`;
                io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
              }
            }
          }
          if (destinoDivergente) {
            const pendenciaDestino = criarPendenciaDestinoDivergente(
              tipoErro === 'erro-leitura-destino'
                ? `Estado real do destino de --aplicar (${destinoAplicar}) não pôde ser verificado devido a erro de leitura.`
                : `Estado real do destino de --aplicar (${destinoAplicar}) diverge das filas do snapshot ou contém JSON inválido.`,
            );
            resultado = {
              ...resultado,
              okDepois: false,
              destinoDivergente: true,
              pendencias: [...resultado.pendencias, pendenciaDestino],
              relatorio: {
                ...resultado.relatorio,
                okDepois: false,
                destinoDivergente: true,
              },
            };
          }
        }

        // --estado nunca regride: se tentaria gravar instante <= existente, recusa antes de persistir e mantém estado.
        const tentariaGravarEstado =
          Boolean(destinoEstado) && (destinoAplicar ? resultado.okProjetado : resultado.okDepois);
        const estadoRegrediria =
          tentariaGravarEstado && estadoExistenteMs !== null && relogioMs <= estadoExistenteMs;

        if (!erroGravacao) {
          if (estadoRegrediria) {
            tipoErro = 'recusa-pre-gravacao';
            erroGravacao = `Recusa ao atualizar estado (${destinoEstado}): instante operacional (${relogioIso}) não é posterior ao registrado (${estadoExistenteIso}); estado mantido sem regressão.`;
            io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
            if (destinoAplicarInexistente) {
              destinoNaoPersistido = true;
              const pendenciaCriacao = criarPendenciaDestinoNaoPersistido(
                `Destino de --aplicar (${destinoAplicar}) era inexistente e não foi criado porque a persistência foi recusada pré-gravação.`,
              );
              resultado = {
                ...resultado,
                okDepois: false,
                destinoNaoPersistido: true,
                pendencias: [...resultado.pendencias, pendenciaCriacao],
                relatorio: {
                  ...resultado.relatorio,
                  okDepois: false,
                  destinoNaoPersistido: true,
                },
              };
            }
          } else {
            if (destinoAplicar) {
              let filasGravadasAgora = false;
              try {
                gravarAtomicamente(
                  destinoAplicar,
                  `${JSON.stringify(resultado.filasResultantes, null, 2)}\n`,
                  io,
                );
                filasGravadasAgora = true;
                gravacoes.filas = true;
                resultado = reconciliarECorrigir(
                  { ...snapshotEfetivo, agora: resultado.relatorio.geradoEm },
                  {
                    padrao: markdownPadrao,
                    aplicar: true,
                  },
                );
              } catch (erro) {
                tipoErro = filasGravadasAgora ? 'erro-pos-gravacao' : 'erro-gravacao';
                erroGravacao = filasGravadasAgora
                  ? `Erro pós-gravação das filas (${destinoAplicar}): ${erro.message}`
                  : `Falha ao gravar filas (${destinoAplicar}): ${erro.message}`;
                io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
                if (!filasGravadasAgora && destinoAplicarInexistente) {
                  destinoNaoPersistido = true;
                  const pendenciaCriacao = criarPendenciaDestinoNaoPersistido(
                    `Destino de --aplicar (${destinoAplicar}) era inexistente e não foi criado devido a falha de gravação (${erro.message}).`,
                  );
                  resultado = {
                    ...resultado,
                    okDepois: false,
                    destinoNaoPersistido: true,
                    pendencias: [...resultado.pendencias, pendenciaCriacao],
                    relatorio: {
                      ...resultado.relatorio,
                      okDepois: false,
                      destinoNaoPersistido: true,
                    },
                  };
                }
              }
            }

            // --estado só avança sem erro de gravação, com okDepois=true, carimbado pelo relógio operacional e estritamente crescente.
            if (destinoEstado && !erroGravacao && resultado.okDepois) {
              if (estadoExistenteMs !== null && relogioMs <= estadoExistenteMs) {
                tipoErro = 'recusa-pre-gravacao';
                erroGravacao = `Recusa ao atualizar estado (${destinoEstado}): instante operacional (${relogioIso}) não é posterior ao registrado (${estadoExistenteIso}); estado mantido sem regressão.`;
                io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
              } else {
                try {
                  gravarAtomicamente(
                    destinoEstado,
                    `${JSON.stringify({ ultimaReconciliacaoEm: relogioIso }, null, 2)}\n`,
                    io,
                  );
                  gravacoes.estado = true;
                } catch (erro) {
                  tipoErro = 'erro-gravacao';
                  erroGravacao = `Falha ao gravar estado (${destinoEstado}): ${erro.message}`;
                  io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroGravacao}`);
                }
              }
            }
          }
        }
      } catch (erro) {
        erroInterno = erro;
      } finally {
        for (let i = locksAdquiridos.length - 1; i >= 0; i -= 1) {
          const caminhoLock = locksAdquiridos[i];
          try {
            io.unlink(caminhoLock);
          } catch (erroUnlink) {
            const prefixoLock =
              gravacoes.filas || gravacoes.estado
                ? 'Erro pós-gravação ao liberar lock'
                : 'Erro ao liberar lock';
            const msgLock = `${prefixoLock} (${caminhoLock}): ${erroUnlink.message}`;
            erroLiberacaoLock = erroLiberacaoLock ? `${erroLiberacaoLock}; ${msgLock}` : msgLock;
          }
        }
      }

      if (erroInterno) {
        const msgAgregada = erroLiberacaoLock
          ? `${erroInterno.message}; ${erroLiberacaoLock}`
          : erroInterno.message;
        throw new Error(msgAgregada);
      }

      if (erroLiberacaoLock) {
        io.stderr(`Erro ao reconciliar (${caminhoSnapshot}): ${erroLiberacaoLock}`);
        if (!erroGravacao) {
          tipoErro =
            gravacoes.filas || gravacoes.estado ? 'erro-pos-gravacao' : 'erro-liberacao-lock';
          erroGravacao = erroLiberacaoLock;
        } else {
          erroGravacao = `${erroGravacao}; ${erroLiberacaoLock}`;
        }
      }

      io.stdout(
        formatarRelatorio(resultado, {
          gravacoes,
          erro: erroGravacao,
          tipoErro,
          simulacao,
          destinoDivergente,
          destinoNaoPersistido,
        }),
      );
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
            simulacao,
            corrigidas: resultado.corrigidas,
            filasResultantes: resultado.filasResultantes,
            pendencias: resultado.pendencias,
            gravacoes,
            ...(destinoDivergente ? { destinoDivergente: true } : {}),
            ...(destinoNaoPersistido ? { destinoNaoPersistido: true } : {}),
            ...(erroGravacao ? { erro: erroGravacao, tipoErro } : {}),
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
    `Comando desconhecido: "${comando ?? ''}". Use "validar [caminho]" ou "reconciliar <snapshot.json> [--padrao <caminho>] [--estado <caminho>] [--aplicar <caminho-filas.json>] [--simulacao]".`,
  );
  return 2;
}

function resolverCaminhoExecucao(caminho, realpathFn = realpathSync) {
  try {
    return path.resolve(realpathFn(caminho));
  } catch {
    return path.resolve(caminho);
  }
}

export function ehExecutadoDireto(
  argv1 = process.argv[1],
  metaUrl = import.meta.url,
  realpathFn = realpathSync,
) {
  if (!argv1) return false;
  return (
    resolverCaminhoExecucao(argv1, realpathFn) ===
    resolverCaminhoExecucao(fileURLToPath(metaUrl), realpathFn)
  );
}

const executadoDireto = ehExecutadoDireto();

if (executadoDireto) {
  process.exitCode = executarCli(process.argv.slice(2));
}
