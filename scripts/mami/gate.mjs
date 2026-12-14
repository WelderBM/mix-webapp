// Gate determinístico mami/gate: fail-closed sem falso vermelho.
// Estados: liberado | pendente (in_progress, sem vermelho) | bloqueado (vermelho).
// Pendente: CI ainda rodando ou veredito ainda não postado — não é falha,
// é espera; o workflow reexecuta em issue_comment/workflow_run/check_run.
// Bloqueado: bloqueantes>0, veredito de outro SHA, CI falhou, arquivo restrito
// sem autorização do dono vinculada ao head SHA exato, transição de label
// fora do mapa de estados (#673).
// Autorização: comentário do dono "Dono: autorizo arquivo restrito <head sha>"
// extraído pelo workflow para autorizacao:{sha}; só libera restrito naquele SHA,
// nunca dispensa CI verde nem veredito 0 bloqueantes.
//
// Revisor-chefe (#681, rubrica #675): modo compatível TRANSITÓRIO.
// Se o extrator retornar undefined para ambos os campos, JSON.stringify
// omite as duas chaves e o gate pula a revisão do chefe (fail-open).
// #681 só encerra com a fiação em .github/workflows, autorizada pelo
// Welder no head SHA exato, e a remoção obrigatória do fallback no mesmo PR.
// A fiação DEVE extrair a identidade
// declarada do implementador (família + sessão) e o comentário estruturado
// do chefe e sempre enviar implementador e vereditoChefe. Sem comentário,
// enviar vereditoChefe:null (pendente com implementador e head válidos).
// vereditoChefe:{chefe,rubrica,bloqueantes,importantes,sha} exige chefe
// independente, rubrica conhecida (string ou lista), ambos os contadores
// zerados e head SHA exato.
//
// Máquina de estado das labels (#673): o estado da frente é UMA label
// estado:* por vez, e só anda pelas transições do mapa abaixo. O gate
// recebe a transição tentada em transicao:{de,para} (label completa
// "estado:pronta" ou nome curto "pronta") e, opcionalmente, o retrato
// pós-transição em labels:[...]. Transição fora do mapa bloqueia com o
// estado atual e o próximo válido — não há caminho manual silencioso:
// a única exceção é excecaoTransicao:{sha,de,para}, que o workflow só
// pode preencher a partir de comentário do dono (linha exata em
// docs/mami/estados-labels.md), vinculada ao head SHA e ao par de/para
// exatos. Exceção de transição não libera arquivo restrito, autorização
// de restrito não desculpa transição, e nenhuma das duas dispensa CI
// verde nem veredito 0 bloqueantes. Sem transicao/labels no JSON o gate
// não opina sobre labels (compatível com o workflow atual, que ainda
// não alimenta esses campos — fiação é arquivo restrito, ver doc).
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Mapa explícito: estado atual -> próximos estados válidos.
// pronta -> em-dev -> em-review -> liberada -> mergeada é o caminho
// feliz; as voltas são retrabalho/pausa nomeados, não atalhos:
// em-dev -> pronta (liberação/pausa da reserva), em-review -> em-dev
// (bloqueante na revisão), liberada -> em-review (head novo pede
// re-revisão) e liberada -> em-dev (CI quebrou / correção). mergeada
// é terminal: nenhum próximo válido.
export const TRANSICOES = Object.freeze({
  pronta: Object.freeze(["em-dev"]),
  "em-dev": Object.freeze(["em-review", "pronta"]),
  "em-review": Object.freeze(["liberada", "em-dev"]),
  liberada: Object.freeze(["mergeada", "em-review", "em-dev"]),
  mergeada: Object.freeze([]),
});
export const ESTADOS = Object.freeze(Object.keys(TRANSICOES));
const TRANSICOES_MAP = new Map(Object.entries(TRANSICOES));

/** "estado:pronta" | "pronta" -> "pronta"; qualquer outra coisa -> null. */
export function normalizarEstado(valor) {
  if (typeof valor !== "string") return null;
  const nome = valor.trim().toLowerCase().replace(/^estado:/, "");
  return TRANSICOES_MAP.has(nome) ? nome : null;
}

const rotulo = (estado) => `estado:${estado}`;
const proximosValidos = (de) =>
  TRANSICOES_MAP.get(de).length
    ? TRANSICOES_MAP.get(de).map(rotulo).join(", ")
    : "nenhum (estado terminal)";

/**
 * Valida uma transição de label. Devolve {ok, de, para, excecao, motivo}:
 * ok só dentro do mapa ou com exceção do dono vinculada ao head SHA e
 * ao par de/para exatos. motivo sempre diz o estado atual e o próximo
 * válido quando bloqueia.
 */
export function validarTransicao(deBruto, paraBruto, excecao, shaHead) {
  const de = normalizarEstado(deBruto);
  const para = normalizarEstado(paraBruto);
  if (!de || !para) {
    return {
      ok: false, de, para, excecao: false,
      motivo: `transição de label desconhecida: de=${JSON.stringify(deBruto ?? null)} para=${JSON.stringify(paraBruto ?? null)}; estados válidos: ${ESTADOS.map(rotulo).join(", ")}`,
    };
  }
  if (TRANSICOES_MAP.get(de).includes(para)) {
    return { ok: true, de, para, excecao: false, motivo: null };
  }
  const excecaoValida = excecao != null && typeof excecao === "object" && !Array.isArray(excecao)
    && typeof shaHead === "string" && /^[0-9a-f]{40}$/i.test(shaHead)
    && typeof excecao.sha === "string" && /^[0-9a-f]{40}$/i.test(excecao.sha)
    && excecao.sha.toLowerCase() === shaHead.toLowerCase()
    && normalizarEstado(excecao.de) === de
    && normalizarEstado(excecao.para) === para;
  if (excecaoValida) return { ok: true, de, para, excecao: true, motivo: null };
  return {
    ok: false, de, para, excecao: false,
    motivo: `transição de label inválida: ${rotulo(de)} -> ${rotulo(para)}; de ${rotulo(de)} o próximo válido é: ${proximosValidos(de)}; exceção exige autorização registrada do dono vinculada ao head SHA e a este par de/para`,
  };
}

const RUBRICAS = new Set([
  "visual", "dados", "workflow", "preco", "texto",
  "dados-firestore", "firestore", "texto-editorial", "editorial",
  "permissao", "workflow-permissao",
]);
const identidade = (valor) =>
  typeof valor === "string"
    ? valor.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim()
    : "";
const rubricaConhecida = (item) => typeof item === "string"
  && item.split(/[+,/]/).every((token) =>
    RUBRICAS.has(token.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")));

export function validarVereditoChefe(vereditoChefe, implementador, shaHead) {
  const v = vereditoChefe;
  const bloquear = (motivo) => ({ ok: false, pendente: false, motivo });
  const autor = identidade(implementador);
  if (!autor) return bloquear("implementador ausente ou inválido");
  if (typeof shaHead !== "string" || !/^[0-9a-f]{40}$/i.test(shaHead)) return bloquear("head SHA inválido");
  if (v == null) return { ok: false, pendente: true, motivo: "aguardando veredito do revisor-chefe" };
  if (typeof v !== "object" || Array.isArray(v)) return bloquear("veredito do chefe malformado");
  const chefe = identidade(v.chefe);
  if (!chefe) return bloquear("revisor-chefe ausente ou inválido");
  // Na dúvida, tratamos "codex 1 2" e "codex12" como a mesma sessão.
  const chefeCompacto = chefe.replaceAll(" ", "");
  if (chefeCompacto === autor.replaceAll(" ", "")) return bloquear("chefe=implementador");
  // Só abrimos exceção para uma palavra contínua como "russellville".
  if (chefeCompacto.includes("russell") && !/^russell\p{L}+$/u.test(chefe)) {
    return bloquear("Russell não pode ser revisor-chefe");
  }
  const rubricas = Array.isArray(v.rubrica) ? v.rubrica : [v.rubrica];
  if (!rubricas.length || !rubricas.every(rubricaConhecida)) {
    return bloquear("rubrica do chefe ausente ou desconhecida");
  }
  if (typeof v.sha !== "string" || !/^[0-9a-f]{40}$/i.test(v.sha)) return bloquear("veredito do chefe sem SHA válido");
  if (v.sha.toLowerCase() !== shaHead.toLowerCase()) return bloquear("veredito do chefe de outro SHA");
  for (const campo of ["bloqueantes", "importantes"]) {
    if (!Number.isInteger(v[campo]) || v[campo] < 0)
      return bloquear(`veredito do chefe exige inteiro não negativo em ${campo}`);
    if (v[campo] > 0) return bloquear(`veredito do chefe: ${v[campo]} ${campo}`);
  }
  return { ok: true, pendente: false, motivo: null };
}

export function avaliar(d) {
  const bloqueios = [], pendencias = [], excecoes = [];
  const shaOk = typeof d?.sha === "string" && /^[0-9a-f]{40}$/i.test(d.sha);
  if (!shaOk) bloqueios.push("sem SHA válido");
  const ci = d?.checks?.ci;
  if (ci === "failure" || ci === "cancelled" || ci === "timed_out") bloqueios.push("CI falhou");
  else if (ci !== "success") pendencias.push("CI pendente");
  const v = d?.veredito;
  if (!v || typeof v !== "object") pendencias.push("aguardando veredito de revisão");
  else {
    if (!Number.isInteger(v.bloqueantes) || v.bloqueantes < 0) bloqueios.push("veredito sem bloqueantes inteiro");
    else if (v.bloqueantes > 0) bloqueios.push(`${v.bloqueantes} bloqueantes`);
    if (typeof v.sha !== "string" || !/^[0-9a-f]{40}$/i.test(v.sha)) bloqueios.push("veredito sem sha obrigatório");
    else if (shaOk && v.sha.toLowerCase() !== d.sha.toLowerCase()) bloqueios.push("veredito de outro SHA");
  }
  if (d?.vereditoChefe !== undefined || d?.implementador !== undefined) {
    const chefe = validarVereditoChefe(d.vereditoChefe, d.implementador, d.sha);
    if (chefe.pendente) pendencias.push(chefe.motivo);
    else if (!chefe.ok) bloqueios.push(chefe.motivo);
  }
  if (d?.restrito) {
    const a = d?.autorizacao;
    const autorizada = shaOk && a && typeof a === "object"
      && typeof a.sha === "string" && /^[0-9a-f]{40}$/i.test(a.sha)
      && a.sha.toLowerCase() === d.sha.toLowerCase();
    if (!autorizada) bloqueios.push("arquivo restrito: Welder (autorização ausente ou de outro SHA)");
  }
  // Máquina de estado das labels (#673): só opina quando a transição
  // e/ou o retrato de labels são informados; malformado falha fechado.
  let transicao = null;
  if (d?.transicao != null) {
    if (typeof d.transicao !== "object" || Array.isArray(d.transicao)) {
      bloqueios.push("transição de label malformada: esperado transicao:{de,para}");
    } else {
      transicao = validarTransicao(d.transicao.de, d.transicao.para, d.excecaoTransicao, shaOk ? d.sha : null);
      if (!transicao.ok) bloqueios.push(transicao.motivo);
      else if (transicao.excecao) excecoes.push(`${rotulo(transicao.de)} -> ${rotulo(transicao.para)}`);
    }
  }
  if (d?.labels != null) {
    if (!Array.isArray(d.labels) || d.labels.some((l) => typeof l !== "string")) {
      bloqueios.push("labels malformadas: esperado lista de nomes de label");
    } else {
      const deEstado = d.labels
        .map((l) => l.trim().toLowerCase())
        .filter((l) => l.startsWith("estado:"));
      const desconhecidas = deEstado.filter((l) => !normalizarEstado(l));
      if (desconhecidas.length) {
        bloqueios.push(`label de estado desconhecida: ${[...new Set(desconhecidas)].join(", ")}; estados válidos: ${ESTADOS.map(rotulo).join(", ")}`);
      }
      const atuais = [...new Set(deEstado.map(normalizarEstado).filter(Boolean))];
      if (atuais.length > 1) {
        bloqueios.push(`estado ambíguo: mais de uma label de estado (${atuais.map(rotulo).join(", ")}); o estado é uma label estado:* por vez`);
      } else if (transicao?.ok && atuais.length === 0) {
        // retrato pós-transição informado tem que carregar o destino:
        // declarar a transição sem a label do para não prova nada.
        bloqueios.push(`labels divergem da transição: retrato sem ${rotulo(transicao.para)} (destino declarado da transição)`);
      } else if (atuais.length === 1 && transicao?.ok && atuais[0] !== transicao.para) {
        bloqueios.push(`labels divergem da transição: retrato está em ${rotulo(atuais[0])}, transição declarada termina em ${rotulo(transicao.para)}`);
      }
    }
  }
  const estado = bloqueios.length ? "bloqueado" : pendencias.length ? "pendente" : "liberado";
  return { estado, bloqueios, pendencias, excecoes };
}
export function formatarSaida(r) {
  const base = r.bloqueios.length ? r.bloqueios.join("; ")
    : r.pendencias.length ? r.pendencias.join("; ") : "dev";
  // exceção aplicada nunca some da saída, nem em pendente/bloqueado
  const detalhe = r.excecoes?.length ? `${base} (exceção do dono: ${r.excecoes.join(", ")})` : base;
  return `${r.estado}: ${detalhe}`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raw = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
  let d; try { d = JSON.parse(raw); } catch { console.log("bloqueado: JSON inválido"); process.exit(1); }
  const r = avaliar(d);
  console.log(formatarSaida(r));
  process.exit(r.estado === "bloqueado" ? 1 : 0);
}
