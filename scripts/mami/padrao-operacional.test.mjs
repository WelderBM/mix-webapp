import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { validarPadraoJson } from './padrao-operacional.mjs';

const ler = (ext) => readFileSync(new URL('../../docs/fluxo/padrao-operacional.' + ext, import.meta.url), 'utf8');
const real = ler('json');
const prosa = ler('md');
const primeiroPrazo = JSON.parse(real).passos.map(p => p.prazo).sort()[0];
const hoje = '2024-02-29';
const fixture = () => ({
  versao: 1,
  cadenciaReconciliacaoHoras: 1,
  dataReavaliacao: hoje,
  passos: [{ id: 'a', titulo: 'Revisar', dono: 'Ana', prazo: hoje }],
});

function rejeitar(texto, codigo) {
  const resultado = validarPadraoJson(texto, { hoje });
  expect(resultado.ok).toBe(false);
  expect(resultado.erros.map(e => e.codigo)).toEqual([codigo]);
}

for (const horas of [1, 168]) {
  it('aceita cadência de ' + horas + ' horas e datas iguais a hoje em ano bissexto', () => {
    const dados = { ...fixture(), cadenciaReconciliacaoHoras: horas };
    expect(validarPadraoJson(JSON.stringify(dados), { hoje })).toEqual({ ok: true, erros: [], dados });
  });
}

it('aceita o documento real no primeiro prazo', () => {
  expect(validarPadraoJson(real, { hoje: primeiroPrazo }).ok).toBe(true);
});

for (const [campo, codigo, valores] of [
  ['versao', 'versao-invalida', [2, 1.5]],
  ['versao', 'tipo-invalido', ['1', null]],
  ['cadenciaReconciliacaoHoras', 'cadencia-invalida', [0, 169, 6.5]],
  ['cadenciaReconciliacaoHoras', 'tipo-invalido', ['6', true]],
  ['dataReavaliacao', 'tipo-invalido', [null]],
  ['dataReavaliacao', 'data-vencida', ['2024-02-28']],
  ['passos', 'passos-vazios', [[]]],
  ['passos', 'tipo-invalido', [{}, null, [null], [[]], ['a']]],
  ['id', 'tipo-invalido', [42]],
  ['id', 'id-invalido', ['', 'A', '-a', 'a_b', 'a'.repeat(65)]],
  ['titulo', 'tipo-invalido', [[], false]],
  ['titulo', 'titulo-invalido', ['', ' x', 'x ', 'a\nb', 'a\u007f']],
  ['dono', 'tipo-invalido', [[], null]],
  ['dono', 'dono-invalido', ['', ' Ana', 'Ana ', '123', 'A\tB']],
  ['dono', 'dono-placeholder', ['TBD.', '(A definir)!', 'PENDENTE', 'responsável', 'N/A',
    'nenhum', 'Ninguém', '-', '?', '<nome>', '[nome].', '(*tBd*)']],
  ['dono', 'dono-multiplo', [',', ';', '/', '&', '|', '+', ' e ', ' OU ', ' And '].map(s => 'Ana' + s + 'Bia').concat('@a @b')],
  ['prazo', 'tipo-invalido', [20261217]],
  ['prazo', 'prazo-vencido', ['2023-12-31']],
  ...['prazo', 'dataReavaliacao'].map(c => [c, 'data-invalida', [
    '2026-02-30', '2023-02-29', '2100-02-29', '2026-13-01', '2026-01-00',
    '2026-1-01', '2026/01/01', '2026-01-01T00:00Z', '2026-01-01-04:00',
  ]]),
]) {
  for (const valor of valores) {
    it('rejeita ' + campo + ' = ' + JSON.stringify(valor), () => {
      const doc = fixture();
      const alvo = Object.hasOwn(doc, campo) ? doc : doc.passos[0];
      alvo[campo] = valor;
      rejeitar(JSON.stringify(doc), codigo);
    });
  }
}

const negativos = [
  ...['Ana—Bia', 'Ana–Bia', 'Ana--Bia', 'Ana -Bia', 'Ana- Bia', 'Ana *e* Bia',
    'Ana _ou_ Bia', 'Ana ~~and~~ Bia', 'Ana (e Bia)', 'Ana or Bia', 'Ana**OR**Bia',
    '-Ana', 'Ana-', '—Ana', 'Ana–', 'ou Ana', 'Ana *e*', '/Ana', 'Ana&'].map(nome =>
    ['dono', 'dono-multiplo', nome, 'separador em ' + nome]),
  ...['TBD=amanhã', 'ＴＢＤ', '{dono}', 'TODO', 'TODO→depois', '｛nome｝'].map(nome =>
    ['dono', 'dono-placeholder', nome, 'placeholder ' + nome]),
  ['dono', 'dono-invalido', 'T\u034fBD', 'CGJ dentro de TBD'],
  ['dono', 'dono-invalido', '★', 'símbolo sem letra'],
  ['titulo', 'titulo-invalido', '\u0301', 'apenas marca combinante'],
  ...[' - ', ' – ', ' — ', ' -- ', '\\', '·', '•'].map(sep =>
    ['dono', 'dono-multiplo', 'Ana' + sep + 'Bia', 'separador ' + sep]),
  ...['a definir depois', 'TBD amanhã', 'pendente de definição', 'TBD:amanhã'].map(nome =>
    ['dono', 'dono-placeholder', nome, 'placeholder com sufixo ' + nome]),
  ['dono', 'dono-invalido', 'T\u200bBD', 'placeholder com espaço de largura zero'],
  ['titulo', 'titulo-invalido', '\u200b', 'apenas espaço de largura zero'],
  ['titulo', 'titulo-invalido', '   ', 'apenas espaços'],
];

for (const campo of ['titulo', 'dono']) {
  for (const cp of [0x034f, 0x115f, 0x1160, 0x17b4, 0x180b, 0x2800, 0x3164, 0xfe0f, 0xffa0, 0xe0100]) {
    const invisivel = String.fromCodePoint(cp);
    const tipo = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
    negativos.push([campo, campo + '-invalido', invisivel, tipo + ' isolado'],
      [campo, campo + '-invalido', 'A' + invisivel + 'na', tipo + ' interno']);
  }
  for (const [tipo, caractere] of [
    ['formatação', '\u200e'], ['separador de linha', '\u2028'], ['separador de parágrafo', '\u2029'],
    ['surrogate alto solitário', '\ud800'], ['surrogate baixo solitário', '\udc00'],
  ]) {
    negativos.push([campo, campo + '-invalido', 'Ana' + caractere, tipo]);
  }
}

for (const [campo, codigo, valor, descricao] of negativos) {
  it('rejeita ' + campo + ' com ' + descricao, () => {
    const doc = fixture();
    doc.passos[0][campo] = valor;
    rejeitar(JSON.stringify(doc), codigo);
  });
}

for (const titulo of ['★', '\u2801', 'Ac\u0327a\u0303o', '123']) {
  it('aceita título visível ' + titulo, () => {
    const doc = fixture();
    doc.passos[0].titulo = titulo;
    expect(validarPadraoJson(JSON.stringify(doc), { hoje }).ok).toBe(true);
  });
}

for (const dono of ['Jean-Luc', 'Maria Clara', 'Ana Anderson', 'Ana Moura', 'Ana Borges',
  '[Ops] Ana [Dev]', '<Ops> Ana <Dev>', '{Ops} Ana {Dev}', 'Todorov', '김민수', 'Ana-Maria', 'Claude Code', 'agy Gemini', 'Tbdias', 'Independente', 'Ana 𐐀']) {
  it('aceita dono ' + dono, () => {
    const doc = fixture();
    doc.passos[0].dono = dono;
    expect(validarPadraoJson(JSON.stringify(doc), { hoje }).ok).toBe(true);
  });
}

const base = JSON.stringify(fixture());

it('não aceita frações que arredondam para inteiros em ponto flutuante', () => {
  rejeitar(base.replace('"versao":1', '"versao":1.00000000000000001'), 'versao-invalida');
  const trocar = n => base.replace('Horas":1', 'Horas":' + n);
  rejeitar(trocar('60.000000000000001e-1'), 'cadencia-invalida');
  expect(validarPadraoJson(trocar('60.0e-1'), { hoje }).ok).toBe(true);
});

for (const campo of [...Object.keys(fixture()), ...Object.keys(fixture().passos[0])]) {
  it('exige ' + campo, () => {
    const doc = fixture();
    const alvo = Object.hasOwn(doc, campo) ? doc : doc.passos[0];
    delete alvo[campo];
    rejeitar(JSON.stringify(doc), 'chave-faltante');
  });
}

it('rejeita sintaxe inválida e raízes escalares ou arrays', () => {
  for (const s of ['', '/* */' + base, base + 'x', '\uFEFF' + base, '{"a":1,}', 'NaN', 'Infinity', null]) {
    rejeitar(s, 'json-invalido');
  }
  for (const s of ['[]', '"texto"', 'null', 'true', '1']) rejeitar(s, 'tipo-invalido');
});

it('confere chaves próprias em todos os níveis antes de aceitar os valores', () => {
  rejeitar('{"versao":2,' + base.slice(1), 'chave-duplicada');
  rejeitar('{"versa\\u006f":2,' + base.slice(1), 'chave-duplicada');
  rejeitar(base.replace('"id"', '"id":"b","id"'), 'chave-duplicada');
  rejeitar('{"x":[{"a":1,"\\u0061":2}]}', 'chave-duplicada');
  rejeitar('{"__proto__":{"poluido":true},' + base.slice(1), 'chave-extra');
  rejeitar(base.replace('"id"', '"constructor":1,"id"'), 'chave-extra');
  expect({}.poluido).toBe(undefined);
});

it('ordena erros pelo esquema de forma determinística', () => {
  const entrada = '{"passos":[],"versao":2}';
  const validar = () => validarPadraoJson(entrada, { hoje });
  const resultado = validar();
  expect(validar()).toEqual(resultado);
  expect(resultado.erros).toEqual([
    { codigo: 'versao-invalida', caminho: '$.versao' },
    { codigo: 'chave-faltante', caminho: '$.cadenciaReconciliacaoHoras' },
    { codigo: 'chave-faltante', caminho: '$.dataReavaliacao' },
    { codigo: 'passos-vazios', caminho: '$.passos' },
  ]);
});

// Títulos resumidos de 9ce3ffb e da emenda #713. Sem título identificável,
// usamos um rótulo genérico. Para casos de persistência, a analogia cobre
// apenas a rejeição do dado, sem reproduzir operações de escrita do #709.
const CORPUS = [
  { id: 'I1', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'prazo-vencido' },
  { id: 'I2', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'chave-extra' },
  { id: 'I3', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'tipo-invalido' },
  { id: 'I4', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'data-invalida' },
  { id: 'I5', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'chave-faltante' },
  { id: 'I6', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'dono-placeholder' },
  { id: 'I7', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'dono-multiplo' },
  { id: 'I8', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'chave-duplicada' },
  { id: 'I9', classe: 'dry-run com correção proposta e estado', mutacao: 'prazo-vencido' },
  { id: 'I10', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'chave-duplicada' },
  { id: 'I11', classe: 'ataque de prosa Markdown registrado no #709', mutacao: 'chave-duplicada' },
  { id: 'I12', classe: 'lock exclusivo bloqueia concorrência', mutacao: 'id-duplicado' },
  { id: 'I13', classe: 'normalização de Markdown no dono e placeholders', mutacao: 'dono-placeholder' },
  { id: 'I14', classe: 'integração filesystem real (tmpdir)', mutacao: 'chave-extra' },
  { id: 'I15', classe: 'symlink em --aplicar e --estado', mutacao: 'chave-extra' },
  { id: 'I16', classe: 'destino divergente após reconciliação', mutacao: 'data-invalida' },
  { id: 'I17', classe: 'rótulos formatados de dono e prazo repetidos', mutacao: 'chave-duplicada' },
  { id: 'I18', classe: 'correções parciais com pendência bloqueante', mutacao: 'prazo-vencido' },
  { id: 'I19', classe: 'normalização iterativa de placeholders', mutacao: 'dono-placeholder' },
  { id: 'I20', classe: 'envolturas Markdown no placeholder', mutacao: 'dono-placeholder' },
  { id: 'I21', classe: 'cerca indentada em qualquer estado', mutacao: 'prazo-vencido' },
  { id: 'I22', classe: 'conjunção formatada no dono múltiplo', mutacao: 'dono-multiplo' },
  { id: 'I23', classe: 'comentário HTML inline aberto', mutacao: 'prazo-vencido' },
  { id: 'I24', classe: 'destino divergente, JSON inválido ou ilegível', mutacao: 'tipo-invalido' },
  { id: 'I25', classe: 'múltiplas menções e hífen com espaços', mutacao: 'dono-multiplo' },
  { id: 'I26', classe: 'falha ao criar destino inexistente', mutacao: 'chave-faltante' },
  { id: 'I27', classe: 'dono múltiplo separado por travessão', mutacao: 'dono-multiplo' },
  { id: 'I28', classe: 'comentário HTML fabrica sublinhado setext', mutacao: 'prazo-vencido' },
  { id: 'I29', classe: 'entidades nomeadas em ATX, HTML e setext', mutacao: 'chave-duplicada' },
  { id: 'I30', classe: 'abertura HTML com > em linha própria', mutacao: 'prazo-vencido' },
  { id: 'I31', classe: 'headings HTML consecutivos após fechamento multilinha', mutacao: 'id-duplicado' },
  { id: 'I32', classe: 'ênfase, tachado e crase em títulos', mutacao: 'chave-duplicada' },
  { id: 'I33', classe: 'heading ATX em item de lista', mutacao: 'prazo-vencido' },
  { id: 'I34', classe: 'régua e setext indentados escondem passo', mutacao: 'prazo-vencido' },
  { id: 'I35', classe: 'entidades e caracteres invisíveis em títulos', mutacao: 'chave-duplicada' },
  { id: 'I36', classe: 'heading HTML em continuação de setext', mutacao: 'prazo-vencido' },
  { id: 'I37', classe: 'setext dentro de lista', mutacao: 'id-duplicado' },
  { id: 'I38', classe: 'citação dentro de lista e lista dentro de citação', mutacao: 'prazo-vencido' },
  { id: 'I39', classe: 'aspas em atributos de tag inline', mutacao: 'chave-duplicada' },
  { id: 'I40', classe: 'destino e título de link CommonMark', mutacao: 'chave-duplicada' },
  { id: 'I41', classe: 'links e imagens adjacentes ou aninhados', mutacao: 'chave-duplicada' },
  { id: 'I42', classe: 'barra em atributo HTML sem aspas', mutacao: 'chave-duplicada' },
  { id: 'I43', classe: 'atributo entre aspas atravessando linhas', mutacao: 'chave-duplicada' },
  { id: 'I44', classe: 'continuação setext em citação e lista com recuo relativo', mutacao: 'prazo-vencido' },
  { id: 'I45', classe: 'heading ATX em continuação de item', mutacao: 'id-duplicado' },
  { id: 'I46', classe: 'entidades HTML em destino ou título de link', mutacao: 'chave-duplicada' },
  { id: 'I47', classe: 'destino angular de link inline', mutacao: 'chave-duplicada' },
  { id: 'I48', classe: 'cadeias de colchetes adjacentes', mutacao: 'chave-duplicada' },
  { id: 'I49', classe: 'continuação preguiçosa em citação e lista', mutacao: 'prazo-vencido' },
  { id: 'I50', classe: 'tab stops com prefixo de citação', mutacao: 'id-duplicado' },
  { id: 'I51', classe: 'gramática inline inválida vira texto literal', mutacao: 'chave-duplicada' },
  { id: 'I52', classe: 'link dentro de link e paridade dos escapes', mutacao: 'chave-duplicada' },
  { id: 'I53', classe: 'definição de referência no meio do parágrafo', mutacao: 'chave-duplicada' },
  { id: 'I54', classe: 'destino ou título de definição na linha seguinte', mutacao: 'chave-duplicada' },
  { id: 'I55', classe: 'lista citada em continuação preguiçosa', mutacao: 'prazo-vencido' },
  { id: 'I56', classe: 'rótulo de definição multilinha', mutacao: 'chave-duplicada' },
  { id: 'I57', classe: 'definição de item irmão e parágrafo do mesmo item', mutacao: 'chave-duplicada' },
  { id: 'I58', classe: 'blocos HTML 1–5 sobrevivem ao branco', mutacao: 'prazo-vencido' },
  { id: 'I59', classe: 'fecho de comentário em crases na coleta de referências', mutacao: 'prazo-vencido' },
  { id: 'I60', classe: 'fecho compartilha hífens com abertura de comentário', mutacao: 'prazo-vencido' },
  { id: 'I61', classe: 'troca de marcador no nível ativo da lista', mutacao: 'id-duplicado' },
  { id: 'I62', classe: 'sublinhado preguiçoso e interrupção por régua', mutacao: 'prazo-vencido' },
  { id: 'I63', classe: 'parênteses soltos em destino angular', mutacao: 'chave-duplicada' },
  { id: 'I64', classe: 'aberturas especiais e precedência de blocos HTML', mutacao: 'chave-duplicada' },
  { id: 'I65', classe: 'autolink interno deixa título externo visível', mutacao: 'chave-duplicada' },
  { id: 'I66', classe: 'troca de marcador abre outra lista só no nível ativo', mutacao: 'id-duplicado' },
  { id: 'I67', classe: 'texto fora da definição forma setext', mutacao: 'chave-duplicada' },
  { id: 'I68', classe: 'marcadores que interrompem parágrafo quebram setext', mutacao: 'prazo-vencido' },
  { id: 'I69', classe: 'primeiro colchete sem escape encerra rótulo', mutacao: 'chave-duplicada' },
  { id: 'I70', classe: 'espaço e tab ao fim da tag ou título', mutacao: 'chave-duplicada' },
  { id: 'I71', classe: 'DEL invalida URI e til continua válido', mutacao: 'chave-duplicada' },
  { id: 'I72', classe: 'espaço Unicode não encerra heading HTML', mutacao: 'prazo-vencido' },
  { id: 'I73', classe: 'código, tag e autolink na fronteira do rótulo', mutacao: 'chave-duplicada' },
  { id: 'I74', classe: 'definição de referência não abre parágrafo', mutacao: 'chave-duplicada' },
  { id: 'I75', classe: 'link ou autolink interno não consome destino externo', mutacao: 'chave-duplicada' },
  { id: 'I76', classe: 'linhas de definição multilinha pertencem à definição', mutacao: 'chave-duplicada' },
  { id: 'I77', classe: 'recuo parcial em listas aninhadas de citação', mutacao: 'prazo-vencido' },
  { id: 'I78', classe: 'espaço Unicode em setext, rótulo e comentário', mutacao: 'chave-duplicada' },
  { id: 'I79', classe: 'citação através de comentário e branco relativo', mutacao: 'prazo-vencido' },
  { id: 'I80', classe: 'título não fornece releitura', mutacao: 'chave-extra' },
  { id: 'I81', classe: 'separador nos checklists', mutacao: 'chave-extra' },
  { id: 'I82', classe: 'marcador antes de link', mutacao: 'id-duplicado' },
  { id: 'I83', classe: 'rótulo setext com separadores', mutacao: 'chave-duplicada' },
  { id: 'I84', classe: 'comentário com recuo do item preserva heading HTML', mutacao: 'prazo-vencido' },
  { id: 'I85', classe: 'heading no item não encerra releitura', mutacao: 'chave-extra' },
  { id: 'I86', classe: 'tipo 6 mantém sobra visível do fechamento no item', mutacao: 'prazo-vencido' },
  { id: 'I87', classe: 'continuação do parágrafo setext', mutacao: 'chave-duplicada' },
  { id: 'I88', classe: 'código no item preserva validação do passo', mutacao: 'prazo-vencido' },
  { id: 'I89', classe: 'encerramento de HTML do item na releitura', mutacao: 'chave-extra' },
  { id: 'I90', classe: 'HTML exige recuo do item antes do passo', mutacao: 'prazo-vencido' },
  { id: 'I91', classe: 'sobra <h2> após comentário tipo 2 esconde duplicada', mutacao: 'chave-duplicada' },
  { id: 'I92', classe: 'continuação preguiçosa em <h2> inline esconde vencido', mutacao: 'prazo-vencido' },
  { id: 'I93', classe: 'comentário inline em lista larga fabrica duplicada', mutacao: 'id-duplicado' },
  { id: 'I94', classe: 'item só com comentário não interrompe setext e esconde vencido', mutacao: 'prazo-vencido' },
  { id: 'I95', classe: 'item de releitura em bloco tipo 6 lido como Markdown', mutacao: 'chave-extra' },
];

function mutar({ id, mutacao }) {
  const n = Number(id.slice(1));
  const doc = fixture();
  const passo = doc.passos[0];
  passo.id = 'i' + n;
  switch (mutacao) {
    case 'prazo-vencido': passo.prazo = (1900 + n) + '-01-01'; break;
    case 'chave-extra': doc['extra' + id] = true; break;
    case 'tipo-invalido': doc.cadenciaReconciliacaoHoras = String(n); break;
    case 'data-invalida': doc.dataReavaliacao = (2024 + n) + '-02-30'; break;
    case 'chave-faltante': delete passo[n % 2 ? 'dono' : 'prazo']; break;
    case 'dono-placeholder': passo.dono = '[nome' + n + ']'; break;
    case 'dono-multiplo': {
      const separadores = [' & ', ' *e* ', ' / ', ' – ', ' - ', ' -- ', ' — '];
      passo.dono = 'Ana' + separadores[n % separadores.length] + 'Bia' + n;
      break;
    }
    case 'id-duplicado': doc.passos.push({ ...passo, titulo: 'Outro' }); break;
    case 'chave-duplicada': {
      const campo = n === 17 ? 'dono' : n === 8 ? 'cadenciaReconciliacaoHoras' : 'passos';
      const pos = n % campo.length;
      const escape = '\\u' + campo.charCodeAt(pos).toString(16).padStart(4, '0');
      const outra = campo.slice(0, pos) + escape + campo.slice(pos + 1);
      const chave = JSON.stringify(campo);
      return JSON.stringify(doc).replace(chave, '"' + outra + '":null,' + chave);
    }
    default: throw new Error(mutacao);
  }
  return JSON.stringify(doc);
}

it('cobre I1 a I95 uma vez cada com entradas distintas', () => {
  expect(CORPUS.map(c => c.id)).toEqual(Array.from({ length: 95 }, (_, i) => 'I' + (i + 1)));
  expect(new Set(CORPUS.map(mutar)).size).toBe(95);
});

it('preserva a conjunção formatada em I22, o hífen em I25 e o travessão em I27', () => {
  const dono = id => JSON.parse(mutar(CORPUS.find(c => c.id === id))).passos[0].dono;
  expect(dono('I22')).toBe('Ana *e* Bia22');
  expect(dono('I25')).toBe('Ana - Bia25');
  expect(dono('I27')).toBe('Ana — Bia27');
});

for (const caso of CORPUS) {
  it(caso.id + ' — ' + caso.classe, () => rejeitar(mutar(caso), caso.mutacao));
}

// Fixar Date.now só no subprocesso mantém a CLI de produção sem flags de teste.
function cli(cwd, ...args) {
  const script = fileURLToPath(new URL('./padrao-operacional.mjs', import.meta.url));
  const relogio = 'Date.now = () => ' + Date.parse(primeiroPrazo + 'T12:00:00Z');
  const { status, stdout, error } = spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(relogio), script, ...args,
  ], { cwd, encoding: 'utf8' });
  if (error) throw error;
  return { status, ...JSON.parse(stdout) };
}

it('CLI resolve o padrão fora do repo e distingue uso errado de arquivo ilegível', () => {
  expect(cli(tmpdir(), 'validar')).toEqual({ status: 0, ok: true, erros: [] });
  expect(cli(tmpdir()).status).toBe(2);
  expect(cli(tmpdir(), 'validar', '')).toEqual({
    status: 1, ok: false, erros: [{ codigo: 'arquivo-ilegivel', caminho: '$' }],
  });
});

for (const [tipo, bytes, codigo] of [
  ['BOM UTF-8', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(real)]), 'json-invalido'],
  ['byte 0xFF dentro do título', (() => {
    const arquivo = Buffer.from(real);
    arquivo[arquivo.indexOf(JSON.parse(real).passos[0].titulo)] = 0xff;
    return arquivo;
  })(), 'arquivo-ilegivel'],
]) {
  it('CLI validar rejeita arquivo com ' + tipo, () => {
    const dir = mkdtempSync(join(tmpdir(), 'padrao-'));
    try {
      const json = join(dir, 'padrao.json');
      writeFileSync(json, bytes);
      expect(cli(dir, 'validar', json)).toEqual({
        status: 1, ok: false, erros: [{ codigo, caminho: '$' }],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

it('a prosa vizinha não altera a decisão nos dois sentidos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'padrao-'));
  try {
    const json = join(dir, 'padrao-operacional.json');
    const md = join(dir, 'padrao-operacional.md');
    const validar = () => validarPadraoJson(readFileSync(json, 'utf8'), { hoje: primeiroPrazo });
    writeFileSync(json, real);
    writeFileSync(md, prosa);
    const antes = validar();
    expect(antes.ok).toBe(true);
    const ataque = prosa + '\nCadência: 999\n## Passos\n## Passos\n- dono: TBD — prazo: 1999-01-01';
    writeFileSync(md, ataque);
    expect(validar()).toEqual(antes);
    rejeitar(ataque, 'json-invalido');
    expect(cli(dir, 'validar', md)).toEqual({
      status: 1, ok: false, erros: [{ codigo: 'json-invalido', caminho: '$' }],
    });
    expect(cli(dir, 'validar', json).status).toBe(0);
    const vencido = JSON.parse(real);
    vencido.passos[0].prazo = '1999-01-01';
    writeFileSync(json, JSON.stringify(vencido));
    const ruim = validar();
    expect(ruim.ok).toBe(false);
    writeFileSync(md, prosa + '\nTudo validado e em dia.');
    expect(validar()).toEqual(ruim);
    expect(cli(dir, 'validar', json).status).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
