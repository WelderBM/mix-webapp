import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CADENCIA_PADRAO_HORAS = 6;

const CADENCIA_MIN_HORAS = 1;
const CADENCIA_MAX_HORAS = 168;
const MS_POR_HORA = 60 * 60 * 1000;

const ESTADOS_FILA = new Set(['aguardando', 'despachada', 'bloqueada', 'concluida']);
const ESTADOS_ISSUE = new Set(['open', 'closed']);
const ESTADOS_PR = new Set(['open', 'closed', 'merged']);
const REGEX_DONO_MULTIPLO = /[,;+/]|\s+e\s+/i;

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

function formatarDataUtc(data) {
  const ano = String(data.getUTCFullYear()).padStart(4, '0');
  const mes = String(data.getUTCMonth() + 1).padStart(2, '0');
  const dia = String(data.getUTCDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function resolverHojeIso(hoje) {
  if (hoje === undefined || hoje === null) {
    return formatarDataUtc(new Date());
  }
  if (hoje instanceof Date) {
    if (Number.isNaN(hoje.getTime())) {
      throw new Error('Data de referência (hoje) inválida.');
    }
    return formatarDataUtc(hoje);
  }
  const iso = parseDataIso(hoje);
  if (!iso) {
    throw new Error(`Data de referência (hoje) inválida: ${String(hoje)}`);
  }
  return iso;
}

function parseInstanteMs(valor) {
  if (valor instanceof Date) {
    const ms = valor.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  if (!texto) return null;

  const match =
    /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/i.exec(
      texto,
    );
  if (!match) return null;
  if (!parseDataIso(match[1])) return null;

  if (match[2] !== undefined) {
    const hora = Number(match[2]);
    const minuto = Number(match[3]);
    const segundo = match[4] !== undefined ? Number(match[4]) : 0;
    if (hora > 23 || minuto > 59 || segundo > 59) return null;

    if (match[6] && match[6].toUpperCase() !== 'Z') {
      const offHora = Number(match[6].slice(1, 3));
      const offMinuto = Number(match[6].slice(4, 6));
      if (offHora > 23 || offMinuto > 59) return null;
    }
  }

  const ms = Date.parse(texto);
  return Number.isNaN(ms) ? null : ms;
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

  const matchReavaliacao = /^\s*(?:\*\*)?Reavalia[cç][aã]o(?:\*\*)?\s*:\s*(.*)$/im.exec(
    normalizado,
  );
  const reavaliacaoRaw = matchReavaliacao ? matchReavaliacao[1].trim() : '';
  const reavaliacao = reavaliacaoRaw || null;

  const matchCadencia =
    /^\s*(?:\*\*)?Cad[eê]ncia de reconcilia[cç][aã]o\s*\(horas\)(?:\*\*)?\s*:\s*(.*)$/im.exec(
      normalizado,
    );
  let cadenciaHoras = null;
  if (matchCadencia) {
    const cadenciaRaw = matchCadencia[1].trim();
    if (cadenciaRaw !== '') {
      // Mantém NaN para valor não numérico, diferenciando cadência inválida de ausente.
      cadenciaHoras = /^[+-]?\d+(?:\.\d+)?$/.test(cadenciaRaw) ? Number(cadenciaRaw) : Number.NaN;
    }
  }

  const temReleitura = /^##\s+Releitura\b/im.test(normalizado);

  const linhas = normalizado.split('\n');
  const passos = [];
  let emProximosPassos = false;

  for (const linha of linhas) {
    const aparada = linha.trim();
    if (/^##\s+Pr[oó]ximos\s+passos\s*$/i.test(aparada)) {
      emProximosPassos = true;
      continue;
    }
    // Encerra a coleta ao encontrar outra seção de nível 1 ou 2 para não misturar checklists.
    if (emProximosPassos && /^#{1,2}\s+/.test(aparada)) {
      break;
    }
    if (!emProximosPassos) continue;

    const matchItem = /^\s*-\s*\[([ xX])\]\s+(.+)$/.exec(linha);
    if (!matchItem) continue;

    const concluido = matchItem[1].toLowerCase() === 'x';
    const conteudo = matchItem[2].trim();
    const segmentos = conteudo.split(/\s*(?:—|–|--)\s*|\s+-\s+(?=(?:dono|prazo)\s*:)/i);

    const partesTexto = [];
    let dono = null;
    let prazo = null;

    for (const segmento of segmentos) {
      if (/^dono\s*:/i.test(segmento)) {
        const valor = segmento.replace(/^dono\s*:/i, '').trim();
        dono = valor || null;
      } else if (/^prazo\s*:/i.test(segmento)) {
        const valor = segmento.replace(/^prazo\s*:/i, '').trim();
        prazo = valor || null;
      } else if (segmento.trim()) {
        partesTexto.push(segmento.trim());
      }
    }

    passos.push({
      texto: partesTexto.join(' — '),
      dono,
      prazo,
      concluido,
    });
  }

  return {
    reavaliacao,
    cadenciaHoras,
    temReleitura,
    passos,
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

  if (!dados.temReleitura) {
    registrar('releitura-ausente', 'Seção de releitura obrigatória no início de ciclo ausente.');
  }

  if (!Array.isArray(dados.passos) || dados.passos.length === 0) {
    registrar('passos-ausentes', 'Nenhum item encontrado na seção "## Próximos passos".');
  } else {
    dados.passos.forEach((passo, indice) => {
      const rotulo = passo?.texto ? `Passo #${indice + 1} ("${passo.texto}")` : `Passo #${indice + 1}`;

      if (!passo?.dono || typeof passo.dono !== 'string' || !passo.dono.trim()) {
        registrar('passo-sem-dono', `${rotulo} não possui dono definido.`);
      } else if (REGEX_DONO_MULTIPLO.test(passo.dono.trim())) {
        registrar(
          'passo-dono-multiplo',
          `${rotulo} define múltiplos donos ("${passo.dono.trim()}"); cada passo exige dono único.`,
        );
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

export function reconciliar(snapshot) {
  const { issuesPorNumero, prsPorNumero } = validarEstruturaSnapshot(snapshot);

  const cadenciaHoras =
    snapshot.cadenciaHoras === undefined ? CADENCIA_PADRAO_HORAS : snapshot.cadenciaHoras;
  if (!ehCadenciaValida(cadenciaHoras)) {
    throw new Error(
      `Snapshot inválido: "cadenciaHoras" deve ser inteiro entre ${CADENCIA_MIN_HORAS} e ${CADENCIA_MAX_HORAS}.`,
    );
  }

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
    } else if (agoraMs >= ultimaMs + cadenciaHoras * MS_POR_HORA) {
      devida = true;
      const horas = ((agoraMs - ultimaMs) / MS_POR_HORA).toFixed(1);
      registrar(
        'reconciliacao-atrasada',
        'erro',
        null,
        `Reconciliação vencida: decorreram ${horas}h desde a última execução (cadência: ${cadenciaHoras}h).`,
        'Executar reconciliação periódica e atualizar ultimaReconciliacaoEm.',
      );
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
        registrar(
          'fila-issue-inexistente',
          'erro',
          item.ref,
          `Issue #${item.ref} está ativa na fila (${item.estado}), mas não existe no estado real.`,
          'Remover item ativo da fila de issues via corrigirFilas.',
        );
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
        'Remover duplicatas ativas mantendo a primeira ocorrência via corrigirFilas.',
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
        registrar(
          'fila-merge-inexistente',
          'erro',
          item.ref,
          `PR #${item.ref} está ativo na fila de merges (${item.estado}), mas não existe no estado real.`,
          'Remover item ativo da fila de merges via corrigirFilas.',
        );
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
      const shaFila = typeof item.headSha === 'string' ? item.headSha.trim() : '';
      const shaPr = typeof pr.headSha === 'string' ? pr.headSha.trim() : '';
      if (shaFila && shaPr && shaFila.toLowerCase() !== shaPr.toLowerCase()) {
        registrar(
          'fila-merge-head-divergente',
          'erro',
          item.ref,
          `PR #${item.ref} mudou de headSha (fila: ${shaFila}, PR atual: ${shaPr}).`,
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
        'Remover duplicatas ativas mantendo a primeira ocorrência via corrigirFilas.',
      );
    }
  }

  for (const issue of issuesPorNumero.values()) {
    if (issue.state === 'open' && !todasRefsIssues.has(issue.number)) {
      registrar(
        'issue-aberta-fora-da-fila',
        'info',
        issue.number,
        `Issue #${issue.number} está aberta, mas não consta na fila de issues.`,
        'Avaliar triagem e enfileirar caso pertença ao ciclo atual.',
      );
    }
  }

  for (const pr of prsPorNumero.values()) {
    if (pr.state === 'open' && !todasRefsMerges.has(pr.number)) {
      registrar(
        'pr-aberto-fora-da-fila',
        'info',
        pr.number,
        `PR #${pr.number} está aberto, mas não consta na fila de merges.`,
        'Avaliar inclusão na fila de merges após revisão cruzada.',
      );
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

  return {
    geradoEm,
    cadenciaHoras,
    devida,
    ok: erros === 0,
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
      corrigidas.push({
        codigo: 'fila-issue-inexistente',
        fila: 'issues',
        ref: item.ref,
        acao: 'removido-item-inexistente',
      });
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
      corrigidas.push({
        codigo: 'fila-duplicada',
        fila: 'issues',
        ref: item.ref,
        acao: 'removida-duplicata-ativa',
      });
      continue;
    }

    issuesAtivasVistas.add(item.ref);
    issuesCorrigidas.push({ ...item });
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
      corrigidas.push({
        codigo: 'fila-merge-inexistente',
        fila: 'merges',
        ref: item.ref,
        acao: 'removido-item-inexistente',
      });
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
      corrigidas.push({
        codigo: 'fila-duplicada',
        fila: 'merges',
        ref: item.ref,
        acao: 'removida-duplicata-ativa',
      });
      continue;
    }

    // Head divergente é mantido intacto de propósito porque exige nova revisão no head atual.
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

export function formatarRelatorio(relatorio) {
  if (!ehObjetoPlano(relatorio) || !ehObjetoPlano(relatorio.resumo)) {
    throw new TypeError('relatorio inválido: esperado objeto gerado por reconciliar().');
  }

  const linhas = [
    '# Relatório de reconciliação MAMI',
    '',
    `- Gerado em: ${relatorio.geradoEm}`,
    `- Cadência (horas): ${relatorio.cadenciaHoras}`,
    `- Devida: ${relatorio.devida ? 'sim' : 'não'}`,
    `- OK: ${relatorio.ok ? 'sim' : 'não'}`,
    `- Contagens: total=${relatorio.resumo.total}, erros=${relatorio.resumo.erros}, infos=${relatorio.resumo.infos}`,
    '',
    '## Divergências',
    '',
  ];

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

  return linhas.join('\n');
}

function executarCli(args) {
  const [comando, caminho] = args;

  if (comando === 'validar') {
    const alvo = caminho || 'docs/fluxo/padrao-operacional.md';
    try {
      const conteudo = readFileSync(alvo, 'utf8');
      const resultado = validarPadrao(conteudo);
      console.log(JSON.stringify(resultado, null, 2));
      process.exitCode = resultado.ok ? 0 : 1;
    } catch (erro) {
      console.error(`Erro ao validar padrão (${alvo}): ${erro.message}`);
      process.exitCode = 1;
    }
    return;
  }

  if (comando === 'reconciliar') {
    if (!caminho) {
      console.error('Uso: padrao-operacional.mjs reconciliar <snapshot.json>');
      process.exitCode = 2;
      return;
    }
    try {
      const snapshot = JSON.parse(readFileSync(caminho, 'utf8'));
      const relatorio = reconciliar(snapshot);
      console.log(formatarRelatorio(relatorio));
      console.log('');
      console.log(JSON.stringify(relatorio, null, 2));
      process.exitCode = relatorio.ok ? 0 : 1;
    } catch (erro) {
      console.error(`Erro ao reconciliar (${caminho}): ${erro.message}`);
      process.exitCode = 1;
    }
    return;
  }

  console.error(
    `Comando desconhecido: "${comando ?? ''}". Use "validar [caminho]" ou "reconciliar <snapshot.json>".`,
  );
  process.exitCode = 2;
}

const executadoDireto =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (executadoDireto) {
  executarCli(process.argv.slice(2));
}
