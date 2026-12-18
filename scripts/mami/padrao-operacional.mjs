import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const documento = new URL('../../docs/fluxo/padrao-operacional.json', import.meta.url);

export function hojeBoaVista(ms = Date.now()) {
  return new Date(ms - 4 * 3600_000).toISOString().slice(0, 10);
}

// JSON.parse já conferiu a gramática. Percorremos o texto original porque
// o objeto resultante conserva apenas a última ocorrência de cada chave.
function verificarTokens(texto, erro) {
  const tokens = texto.matchAll(/"(?:\\.|[^"\\])*"|[{}[\],:]|[^\s{}[\],:"]+/g);
  const proximo = () => tokens.next().value[0];

  function valor(token, caminho) {
    if (token !== '{' && token !== '[') {
      // Uma fração pode arredondar para inteiro no JSON.parse (IEEE 754).
      // Confira a posição decimal original nos dois campos numéricos.
      if ((caminho === '$.versao' || caminho === '$.cadenciaReconciliacaoHoras')
          && /^[0-9]/.test(token) && Number.isInteger(Number(token))) {
        const [mantissa, expoente = '0'] = token.split(/e/i);
        const fracao = mantissa.split('.')[1] ?? '';
        const casas = fracao.length - Number(expoente);
        const digitos = mantissa.replace('.', '');
        if (casas > 0 && /[1-9]/.test(digitos.slice(-casas))) {
          erro(caminho === '$.versao' ? 'versao-invalida' : 'cadencia-invalida', caminho);
        }
      }
      return;
    }
    const objeto = token === '{';
    const chaves = new Set();
    let indice = 0;
    let atual = proximo();
    while (atual !== '}' && atual !== ']') {
      if (objeto) {
        const chave = JSON.parse(atual);
        const campo = caminho + '.' + chave;
        if (chaves.has(chave)) erro('chave-duplicada', campo);
        chaves.add(chave);
        proximo(); // dois-pontos
        valor(proximo(), campo);
      } else {
        valor(atual, caminho + '[' + indice++ + ']');
      }
      atual = proximo();
      if (atual === ',') atual = proximo();
    }
  }
  valor(proximo(), '$');
}

function dataValida(data) {
  if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const dia = new Date(data + 'T00:00:00Z');
  return Number.isFinite(dia.getTime()) && dia.toISOString().startsWith(data);
}

function textoValido(s) {
  return s.trim() === s && /[\p{L}\p{N}\p{P}\p{S}]/u.test(s)
    && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/u.test(s);
}

function problemaDono(s) {
  if (!textoValido(s)) return 'dono-invalido';
  // Normalizar só para comparar, sem alterar o documento retornado.
  const nome = s.normalize('NFKC').toLowerCase();
  const limpo = nome.replace(/^[\p{P}\p{S}\s]+/u, '');
  if (/^(?:tbd|todo|a\s+definir|pendente|respons[aá]vel|n\/a|nenhum|ningu[eé]m)(?:$|[\s\p{P}\p{S}])/u.test(limpo)
      || /^[\p{P}\p{S}\s]*(?:<[^<>]*>|\[[^\[\]]*\]|\{[^{}]*\})[\p{P}\p{S}\s]*$/u.test(nome)
      || /^[-?]+$/.test(nome)) return 'dono-placeholder';
  if (!/\p{L}/u.test(s)) return 'dono-invalido';
  // Só o hífen simples interno ao nome liga letras (inclusive com acentos combinantes).
  if (/[,;/&|+\\·•–—]|(?<![\p{L}\p{M}])-|-(?!\p{L})/u.test(nome)
      || /(?:^|[\s\p{P}\p{S}])(?:e|ou|and|or)(?=$|[\s\p{P}\p{S}])/u.test(nome)
      || /@\S+.*@\S+/.test(nome)) return 'dono-multiplo';
}

export function validarPadraoJson(texto, opcoes = {}) {
  const erros = [];
  const erro = (codigo, caminho) => erros.push({ codigo, caminho });
  const falha = () => ({ ok: false, erros });
  let dados;
  try {
    if (typeof texto !== 'string') throw new TypeError();
    dados = JSON.parse(texto);
    verificarTokens(texto, erro);
  } catch {
    return { ok: false, erros: [{ codigo: 'json-invalido', caminho: '$' }] };
  }
  if (erros.length) return falha();

  const hoje = opcoes?.hoje === undefined ? hojeBoaVista() : opcoes.hoje;
  if (!dataValida(hoje)) {
    erro('data-invalida', 'hoje');
    return falha();
  }

  function objeto(item, caminho, esquema) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      erro('tipo-invalido', caminho);
      return;
    }
    for (const chave of Object.keys(item).sort()) {
      if (!Object.hasOwn(esquema, chave)) erro('chave-extra', caminho + '.' + chave);
    }
    for (const [chave, [tipo, validar]] of Object.entries(esquema)) {
      const campo = caminho + '.' + chave;
      const valor = item[chave];
      if (!Object.hasOwn(item, chave)) erro('chave-faltante', campo);
      else if (tipo === 'array' ? !Array.isArray(valor) : typeof valor !== tipo) {
        erro('tipo-invalido', campo);
      } else {
        const codigo = validar(valor, campo);
        if (codigo) erro(codigo, campo);
      }
    }
  }

  const data = (vencida) => ['string', (s) => {
    if (!dataValida(s)) return 'data-invalida';
    if (s < hoje) return vencida;
  }];
  const ids = new Set();
  const passo = {
    id: ['string', (id) => {
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) return 'id-invalido';
      if (ids.has(id)) return 'id-duplicado';
      ids.add(id);
    }],
    titulo: ['string', (s) => !textoValido(s) && 'titulo-invalido'],
    dono: ['string', problemaDono],
    prazo: data('prazo-vencido'),
  };
  objeto(dados, '$', {
    versao: ['number', (n) => n !== 1 && 'versao-invalida'],
    cadenciaReconciliacaoHoras: ['number', (n) =>
      (!Number.isInteger(n) || n < 1 || n > 168) && 'cadencia-invalida'],
    dataReavaliacao: data('data-vencida'),
    passos: ['array', (lista, caminho) => {
      if (!lista.length) return 'passos-vazios';
      lista.forEach((item, i) => objeto(item, caminho + '[' + i + ']', passo));
    }],
  });
  return erros.length ? falha() : { ok: true, erros, dados };
}

function executar([comando, caminho, ...extras]) {
  const falha = (codigo) => ({ ok: false, erros: [{ codigo, caminho: '$' }] });
  if (comando !== 'validar' || extras.length) {
    process.exitCode = 2;
    return falha('uso-invalido');
  }
  try {
    const bytes = readFileSync(caminho ?? documento);
    // Preserve o BOM para que JSON.parse o rejeite.
    const texto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const { ok, erros } = validarPadraoJson(texto);
    process.exitCode = ok ? 0 : 1;
    return { ok, erros };
  } catch {
    process.exitCode = 1;
    return falha('arquivo-ilegivel');
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(executar(process.argv.slice(2))));
}
