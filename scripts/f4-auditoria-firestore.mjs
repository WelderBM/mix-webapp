#!/usr/bin/env node
/**
 * F4 — Auditoria SOMENTE LEITURA do Firestore (Mix Novidades)
 * ============================================================
 * Preparado em 2026-12-12 (madrugada). NÃO foi executado pelo agente:
 * quem roda, com credenciais próprias, é o Welder.
 *
 * O que faz:
 *   - Lê (só `.get()`) as coleções `products` e `banners` (se existir)
 *     e o documento `settings/general`.
 *   - Procura: hosts placeholder (placehold.co, images.unsplash.com,
 *     via.placeholder.com, dummyimage.com, picsum.photos), links
 *     wa.me / api.whatsapp.com com número != oficial, theme fora da
 *     paleta vermelha oficial, bowModels[].imageUrl vazio/placeholder,
 *     imageUrl / images[].url / variants[].imageUrl vazios ou externos.
 *   - NÃO lê coleções de pedidos/clientes (allowlist fechada abaixo).
 *   - NÃO escreve nada no Firestore: nenhum set/update/delete/add/
 *     batch/transaction neste arquivo. A única escrita possível é o
 *     arquivo local de relatório, se `--out` for passado.
 *
 * Guardas (abortam ANTES de qualquer leitura no Firestore):
 *   1. Caminho da credencial vem de env (nunca embutido no código).
 *   2. EXPECTED_PROJECT_ID (env) == --confirm-project (arg) ==
 *      project_id dentro do JSON da service account. Qualquer
 *      divergência = aborta sem inicializar o firebase-admin.
 *   3. Número oficial de WhatsApp vem de env/arg (não é inventado aqui).
 *
 * Uso (ver f4-preparo-2026-12-12.md para o passo a passo):
 *   EXPECTED_PROJECT_ID=<projeto> \
 *   FIREBASE_SERVICE_ACCOUNT_PATH=/caminho/fora/do/repo/sa.json \
 *   OFFICIAL_WHATSAPP_NUMBER=<digitos-com-ddi> \
 *   ALLOWED_IMAGE_HOSTS=<host1,host2> \
 *   node f4-auditoria-firestore-2026-12-12.mjs \
 *     --confirm-project=<projeto> --out=relatorio-f4.json
 *
 * ALLOWED_IMAGE_HOSTS (opcional): hosts de imagem já aprovados (ex.: o
 *   host real das fotos da loja), separados por vírgula — sem isso, toda
 *   imagem externa fora do Firebase Storage vira achado "revisar" e o
 *   resumo por host é quem decide o next.config.ts.
 * Exit codes: 0 = sem bloqueantes · 2 = achou bloqueante(s) ·
 *             1 = erro de uso/guarda/conexão (nada foi auditado).
 */

import { readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// ---------------------------------------------------------------- config

const PLACEHOLDER_HOSTS = [
  "placehold.co",
  "images.unsplash.com",
  "via.placeholder.com",
  "dummyimage.com",
  "picsum.photos",
];

// Identidade oficial Mix Novidades (vermelho). Comparação case-insensitive.
const OFFICIAL_PALETTE = new Set(["#e3141e", "#b30f1f", "#6b0f1a", "#fdecec"]);

// Allowlist fechada de coleções auditáveis. Pedidos/clientes NUNCA entram:
// qualquer coleção fora desta lista aborta o script.
const ALLOWED_COLLECTIONS = new Set(["products", "banners", "categories", "tags"]);
const DEFAULT_COLLECTIONS = ["products", "banners"];
const SETTINGS_DOC = ["settings", "general"]; // coleção, doc

// Hosts de imagem esperados (Firebase/Google Storage): não são defeito,
// mas aparecem no resumo para a decisão do next.config.ts.
const KNOWN_IMAGE_HOSTS = new Set(["firebasestorage.googleapis.com", "storage.googleapis.com"]);

const PAGE_SIZE = 500;
const MAX_VALUE_LEN = 160; // trunca valores no relatório (não despeja texto)

// ---------------------------------------------------------------- args/env

const KNOWN_ARGS = new Set(["confirm-project", "expected-project", "official-whatsapp", "out"]);
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--([^=]+)(?:=(.*))?$/);
    if (!m) fail(`argumento não reconhecido: ${argv[i]} (use --flag=valor).`);
    if (!KNOWN_ARGS.has(m[1])) fail(`flag desconhecida: --${m[1]}.`);
    args[m[1]] = m[2] ?? argv[++i];
    if (args[m[1]] == null || args[m[1]].startsWith("--"))
      fail(`flag --${m[1]} precisa de valor (--${m[1]}=valor).`);
  }
  return args;
}

function fail(msg, jaLeu = false) {
  console.error(`\nABORTADO: ${msg}`);
  console.error(jaLeu
    ? "Leitura parcial pode ter ocorrido; NADA foi escrito no Firestore."
    : "Nada foi lido nem escrito no Firestore.");
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2));

const expectedProject = process.env.EXPECTED_PROJECT_ID || args["expected-project"];
const confirmProject = args["confirm-project"];
const credentialPath =
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
const officialWhatsAppRaw = process.env.OFFICIAL_WHATSAPP_NUMBER || args["official-whatsapp"];
const officialWhatsApp = (officialWhatsAppRaw || "").replace(/\D/g, "");
const allowedImageHosts = new Set(
  (process.env.ALLOWED_IMAGE_HOSTS || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
);
const collections = (process.env.AUDIT_COLLECTIONS || DEFAULT_COLLECTIONS.join(","))
  .split(",")
  .map((c) => c.trim())
  .filter(Boolean);

if (!expectedProject) fail("defina EXPECTED_PROJECT_ID (env) com o project id esperado.");
if (!confirmProject)
  fail("passe --confirm-project=<project-id> confirmando explicitamente o alvo.");
if (confirmProject !== expectedProject)
  fail(`--confirm-project (${confirmProject}) != EXPECTED_PROJECT_ID (${expectedProject}).`);
if (!credentialPath)
  fail("defina FIREBASE_SERVICE_ACCOUNT_PATH (ou GOOGLE_APPLICATION_CREDENTIALS) " +
       "apontando para o JSON da service account, fora do repositório.");
if (!officialWhatsApp || officialWhatsApp.length < 12)
  fail("defina OFFICIAL_WHATSAPP_NUMBER com o número oficial completo, com DDI+DDD; sem DDI geraria bloqueante falso em massa.");
for (const c of collections) {
  if (!ALLOWED_COLLECTIONS.has(c))
    fail(`coleção "${c}" fora da allowlist (${[...ALLOWED_COLLECTIONS].join(", ")}). ` +
         "Pedidos/clientes não são auditados por este script.");
}

// Guarda de projeto: lê o JSON local e confere o project_id ANTES de
// inicializar o firebase-admin ou tocar na rede.
let serviceAccount;
try {
  serviceAccount = JSON.parse(readFileSync(credentialPath, "utf8"));
} catch (e) {
  fail(`não consegui ler/parsear a credencial no caminho informado (${e.code || e.message}).`);
}
if (process.env.FIRESTORE_EMULATOR_HOST)
  fail("FIRESTORE_EMULATOR_HOST está definido: a auditoria leria o emulador local, " +
       "não o projeto real. Remova a variável (unset) e rode de novo.");
if (serviceAccount.type !== "service_account")
  fail("o JSON informado não é de service account (campo type != service_account).");
if (serviceAccount.project_id !== expectedProject) {
  fail(
    `project_id da credencial (${serviceAccount.project_id ?? "ausente"}) != ` +
      `esperado (${expectedProject}). Confira se pegou a credencial do ambiente certo ` +
      "(staging x produção).",
  );
}

// firebase-admin é resolvido a partir da pasta deste script (subpaths
// modulares firebase-admin/app e firebase-admin/firestore). Se ele não
// estiver instalado ali, aponte FIREBASE_ADMIN_MODULE para a pasta do
// pacote já existente no checkout (ex.:
// .../mix-webapp/node_modules/firebase-admin; também aceita o caminho
// legado .../firebase-admin/lib/index.js).
// NÃO copie este script, a credencial nem o relatório para dentro do
// repositório: tudo fica fora, para um `git add .` não commitar nada.
// Nada é instalado por este script.
async function loadFirebaseAdminModular(spec) {
  const trimmed = typeof spec === "string" ? spec.trim() : "";
  let appMod;
  let firestoreMod;
  if (!trimmed) {
    [appMod, firestoreMod] = await Promise.all([
      import("firebase-admin/app"),
      import("firebase-admin/firestore"),
    ]);
  } else if (!trimmed.includes("/") && !trimmed.includes("\\") && !trimmed.startsWith(".")) {
    [appMod, firestoreMod] = await Promise.all([
      import(`${trimmed}/app`),
      import(`${trimmed}/firestore`),
    ]);
  } else {
    const abs = resolve(trimmed);
    const anchor = statSync(abs).isDirectory() ? join(abs, "package.json") : abs;
    const req = createRequire(anchor);
    [appMod, firestoreMod] = await Promise.all([
      import(pathToFileURL(req.resolve("firebase-admin/app")).href),
      import(pathToFileURL(req.resolve("firebase-admin/firestore")).href),
    ]);
  }
  const appApi = appMod.initializeApp ? appMod : (appMod.default ?? appMod);
  const firestoreApi = firestoreMod.getFirestore ? firestoreMod : (firestoreMod.default ?? firestoreMod);
  const { initializeApp, cert } = appApi;
  const { getFirestore, FieldPath } = firestoreApi;
  if (typeof initializeApp !== "function" || typeof cert !== "function" ||
      typeof getFirestore !== "function" || typeof FieldPath?.documentId !== "function") {
    throw new Error(
      "API modular ausente (esperado initializeApp/cert em firebase-admin/app e getFirestore/FieldPath em firebase-admin/firestore)",
    );
  }
  return { initializeApp, cert, getFirestore, FieldPath };
}

let initializeApp, cert, getFirestore, FieldPath;
try {
  ({ initializeApp, cert, getFirestore, FieldPath } =
    await loadFirebaseAdminModular(process.env.FIREBASE_ADMIN_MODULE));
} catch (e) {
  fail(`firebase-admin não resolvido (${e.code || e.message}). ` +
       "Rode de um checkout que já tenha a dependência ou defina FIREBASE_ADMIN_MODULE.");
}

if (serviceAccount.authDomain &&
    !String(serviceAccount.authDomain).startsWith(`${expectedProject}.`))
  console.error(`AVISO: authDomain da credencial (${serviceAccount.authDomain}) não ` +
    `começa com o projeto esperado (${expectedProject}). O project_id confere, mas ` +
    "confirme visualmente que é a credencial do ambiente certo antes de confiar.");
if (resolve(credentialPath).includes("/mix-webapp/"))
  console.error("AVISO: a credencial está dentro de um checkout mix-webapp — " +
    "mova para fora do repositório para nunca ser commitada.");

const app = initializeApp({
  credential: cert(serviceAccount),
  projectId: expectedProject,
});
if (app.options.projectId !== expectedProject)
  fail("projectId do app inicializado diverge do esperado.");
const db = getFirestore(app);

// ---------------------------------------------------------------- achados

const findings = [];
const seen = new Set();

function add(severity, collection, docId, path, type, detail) {
  const key = [collection, docId, path, type, detail].join("|");
  if (seen.has(key)) return;
  seen.add(key);
  findings.push({ severity, collection, docId, path, type, detail: String(detail).slice(0, MAX_VALUE_LEN) });
}
// severity: "bloqueante" (placeholder / wa.me errado / tema fora da paleta)
//           "revisar"    (imagem vazia ou externa não classificada)
//           "info"      (ex.: roxo de Serviços Digitais, legítimo e separado)

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}
function isPlaceholderHost(host) {
  return host != null && PLACEHOLDER_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}
function normalizeHex(v) {
  if (typeof v !== "string") return null;
  let h = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(h)) h = `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  return /^#[0-9a-f]{6}$/.test(h) ? h : null;
}
const looksLikeServicosDigitais = (s) =>
  /servi[cç]os?\s+digitais|servicos-digitais/i.test(String(s ?? ""));

// Varredura genérica de strings: placeholder e wa.me em QUALQUER campo
// (descrição, bannerLink, whatsappGroupLink, etc.). Não despeja o texto
// inteiro no relatório: só o host/número casado.
function scanString(collection, docId, path, value) {
  // Texto livre (descrição) pode só CITAR um host/número: vira "revisar",
  // não bloqueante. Campo estruturado (link/imagem) continua bloqueante.
  const textoLivre = /(^|\.)(description|descricao|subtitle|title|name)$/i.test(path);
  for (const host of PLACEHOLDER_HOSTS) {
    if (value.toLowerCase().includes(host))
      add(textoLivre ? "revisar" : "bloqueante", collection, docId, path,
          textoLivre ? "host-citado-em-texto" : "host-placeholder", host);
  }
  const waRe = /(?:wa\.me\/|(?:api|web)\.whatsapp\.com\/send\/?\?[^"'\s]*phone=|whatsapp:\/\/send\?[^"'\s]*phone=)(\+?[\d][\d\s()\-]{7,}\d)/gi;
  for (const m of value.matchAll(waRe)) {
    const digits = m[1].replace(/\D/g, "");
    if (!digits || digits === officialWhatsApp) continue;
    if (officialWhatsApp.endsWith(digits) && digits.length >= 10) {
      // Mesmo número, sem DDI: o wa.me pode até funcionar, mas padronizar.
      add("revisar", collection, docId, path, "whatsapp-sem-ddi",
          `wa.me/${digits} é o oficial sem DDI`);
    } else {
      add(textoLivre ? "revisar" : "bloqueante", collection, docId, path,
          "whatsapp-numero-divergente",
          `wa.me/${digits} != oficial ${officialWhatsApp}`);
    }
  }
}

const isPlainObject = (v) => {
  if (!v || typeof v !== "object") return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
// Só recursa em objetos planos/arrays/strings: Timestamp, GeoPoint e
// DocumentReference são ignorados (sem isso, uma referência poderia
// estourar a pilha). `previousImageUrl` é pulado: imagem anterior p/
// desfazer troca, não renderiza — placeholder nela não bloqueia
// master/next.config (vira só "revisar" no check específico).
function scanValue(collection, docId, path, value) {
  if (typeof value === "string") scanString(collection, docId, path, value);
  else if (Array.isArray(value))
    value.forEach((v, i) => scanValue(collection, docId, `${path}[${i}]`, v));
  else if (isPlainObject(value))
    for (const [k, v] of Object.entries(value)) {
      if (k === "previousImageUrl") continue;
      scanValue(collection, docId, path ? `${path}.${k}` : k, v);
    }
}

// Checagem específica de campo de imagem: vazio / placeholder / externo.
function checkImageField(collection, docId, path, value, { required = false } = {}) {
  if (value == null) {
    if (required) add("revisar", collection, docId, path, "imagem-ausente", "null/undefined");
    return;
  }
  if (typeof value !== "string" || value.trim() === "") {
    add("revisar", collection, docId, path, "imagem-vazia", JSON.stringify(value ?? null));
    return;
  }
  const trimmed = value.trim();
  const host = hostOf(trimmed.startsWith("//") ? `https:${trimmed}` : trimmed);
  if (isPlaceholderHost(host)) {
    return; // já é bloqueante "host-placeholder" na varredura genérica
  } else if (host && KNOWN_IMAGE_HOSTS.has(host)) {
    add("info", collection, docId, path, "imagem-host-conhecido", host);
  } else if (host && !allowedImageHosts.has(host)) {
    add("revisar", collection, docId, path, "imagem-externa", host);
  } else if (!host && !trimmed.startsWith("/")) {
    add("revisar", collection, docId, path, "imagem-url-invalida", trimmed);
  }
}

function auditProduct(docId, d) {
  const temImagemNova = Array.isArray(d.images) &&
    d.images.some((img) => typeof img?.url === "string" && img.url.trim() !== "");
  // imageUrl legado vazio com images[] válido é o esperado pós-F1: só
  // checa o legado quando ele é a (única) imagem. Placeholder no legado
  // continua bloqueante pela varredura genérica.
  if (!temImagemNova) checkImageField("products", docId, "imageUrl", d.imageUrl);
  if (typeof d.previousImageUrl === "string" && isPlaceholderHost(hostOf(d.previousImageUrl)))
    add("revisar", "products", docId, "previousImageUrl",
        "imagem-anterior-placeholder", hostOf(d.previousImageUrl));
  if (Array.isArray(d.images)) {
    if (d.images.length === 0)
      add("revisar", "products", docId, "images", "images-vazio", "[]");
    d.images.forEach((img, i) => checkImageField("products", docId, `images[${i}].url`, img?.url, { required: true }));
  } else if (d.imageUrl == null) {
    add("revisar", "products", docId, "imageUrl", "sem-imagem", "sem images[] nem imageUrl");
  }
  if (Array.isArray(d.variants))
    d.variants.forEach((v, i) => {
      if (v?.imageUrl != null)
        checkImageField("products", docId, `variants[${i}].imageUrl`, v.imageUrl);
    });
}

function auditSettingsGeneral(docId, d) {
  const col = "settings";
  // WhatsApp oficial gravado nas configurações
  const wa = String(d.whatsappNumber ?? "").replace(/\D/g, "");
  if (!wa) add("bloqueante", col, docId, "whatsappNumber", "whatsapp-ausente", String(d.whatsappNumber ?? ""));
  else if (wa !== officialWhatsApp)
    add("bloqueante", col, docId, "whatsappNumber", "whatsapp-numero-divergente",
        `${wa} != oficial ${officialWhatsApp}`);

  // Tema: primária/secundária fora da paleta vermelha oficial.
  // (Coral #FF6B6B do seed antigo cai aqui; roxo idem — salvo se o
  // contexto for Serviços Digitais, sub-marca roxa legítima e separada.)
  for (const field of ["primaryColor", "secondaryColor"]) {
    const raw = d.theme?.[field];
    if (raw == null) {
      if (field === "primaryColor")
        add("revisar", col, docId, `theme.${field}`, "tema-ausente", "");
      continue;
    }
    const hex = normalizeHex(raw);
    if (!hex) {
      add("revisar", col, docId, `theme.${field}`, "tema-formato-invalido", raw);
    } else if (!OFFICIAL_PALETTE.has(hex)) {
      const sd = looksLikeServicosDigitais(d.storeName) || looksLikeServicosDigitais(docId);
      // Primária fora da paleta bloqueia (cor da marca; coral/roxo é o
      // defeito caçado). Secundária é "revisar": neutro pode ser legítimo.
      add(sd ? "info" : field === "primaryColor" ? "bloqueante" : "revisar",
          col, docId, `theme.${field}`,
          sd ? "tema-servicos-digitais" : "tema-fora-da-paleta",
          `${hex} fora de ${[...OFFICIAL_PALETTE].join("/")}`);
    }
  }

  if (d.theme?.backgroundColor != null)
    add("info", col, docId, "theme.backgroundColor", "tema-background", d.theme.backgroundColor);
  if (d.theme?.activeTheme && d.theme.activeTheme !== "default")
    add("info", col, docId, "theme.activeTheme", "tema-sazonal-ativo", d.theme.activeTheme);

  // Modelos de laço
  if (Array.isArray(d.bowModels))
    d.bowModels.forEach((m, i) =>
      checkImageField(col, docId, `bowModels[${i}].imageUrl (${m?.name ?? m?.id ?? "?"})`, m?.imageUrl, { required: true }));

  // Banners/vitrines da home moram aqui (homeSections[].bannerUrl/bannerLink);
  // bannerLink com wa.me errado já é pego pela varredura genérica.
  if (Array.isArray(d.homeSections))
    d.homeSections.forEach((s, i) => {
      if (s?.bannerUrl != null)
        checkImageField(col, docId, `homeSections[${i}].bannerUrl (${s?.title ?? s?.id ?? "?"})`, s.bannerUrl);
    });
}

// ---------------------------------------------------------------- leitura
// Somente .get(). Paginação por documentId para não estourar memória.

async function readCollection(name, onDoc) {
  let total = 0;
  let last = null;
  for (;;) {
    let q = db.collection(name)
      .orderBy(FieldPath.documentId())
      .limit(PAGE_SIZE);
    if (last) q = q.startAfter(last);
    const snap = await q.get(); // <-- única operação: leitura
    if (snap.empty) break;
    for (const doc of snap.docs) { onDoc(doc.id, doc.data() ?? {}); total++; }
    last = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE_SIZE) break;
  }
  return total;
}

const counts = {};
try {
  for (const name of collections) {
    counts[name] = await readCollection(name, (id, data) => {
      scanValue(name, id, "", data);
      if (name === "products") auditProduct(id, data);
      if (name === "categories" || name === "tags") {
        for (const f of ["imageUrl", "bannerUrl", "image", "iconUrl"])
          if (data[f] != null) checkImageField(name, id, f, data[f]);
      }
      if (name === "banners") {
        // Forma exata de um doc de banner não foi verificada no código;
        // cobre os nomes de campo prováveis sem assumir o resto.
        for (const f of ["imageUrl", "bannerUrl", "image", "url"])
          if (data[f] != null) checkImageField(name, id, f, data[f]);
      }
    });
  }

  const settingsSnap = await db.collection(SETTINGS_DOC[0]).doc(SETTINGS_DOC[1]).get();
  counts["settings/general"] = settingsSnap.exists ? 1 : 0;
  if (!settingsSnap.exists) {
    add("bloqueante", "settings", "general", "", "settings-ausente",
        "documento settings/general não existe neste projeto");
  } else {
    const data = settingsSnap.data() ?? {};
    scanValue("settings", "general", "", data);
    auditSettingsGeneral("general", data);
  }
} catch (e) {
  fail(`erro de leitura no Firestore (${e.code || e.message}). ` +
       "Confira permissão da service account (só leitura basta) e o projeto.", true);
}

// ---------------------------------------------------------------- relatório

const bySeverity = { bloqueante: 0, revisar: 0, info: 0 };
const byType = {};
const externalHosts = {};
for (const f of findings) {
  bySeverity[f.severity]++;
  byType[f.type] = (byType[f.type] ?? 0) + 1;
  if (f.type === "imagem-externa" || f.type === "imagem-host-conhecido")
    externalHosts[f.detail] = (externalHosts[f.detail] ?? 0) + 1;
}

const report = {
  auditoria: "F4 Firestore somente-leitura",
  geradoEm: new Date().toISOString(),
  projectId: expectedProject,
  documentosLidos: counts,
  resumo: { ...bySeverity, porTipo: byType, hostsExternosDeImagem: externalHosts },
  achados: findings,
};

console.log(`\nF4 — auditoria Firestore (somente leitura) · projeto: ${expectedProject}`);
console.log(`Documentos lidos: ${JSON.stringify(counts)}`);
console.log(`Bloqueantes: ${bySeverity.bloqueante} · Revisar: ${bySeverity.revisar} · Info: ${bySeverity.info}`);
if (Object.keys(byType).length)
  console.log(`Por tipo: ${JSON.stringify(byType)}`);
if (Object.keys(externalHosts).length)
  console.log(`Hosts externos de imagem (decidir next.config.ts): ${JSON.stringify(externalHosts)}`);
for (const f of findings.filter((x) => x.severity !== "info"))
  console.log(`  [${f.severity}] ${f.collection}/${f.docId} ${f.path} — ${f.type}: ${f.detail}`);
if (bySeverity.bloqueante === 0)
  console.log("Nenhum bloqueante: sem placeholder, sem wa.me divergente, tema na paleta.");

if (args.out) {
  if (resolve(args.out).includes("/mix-webapp/"))
    console.error("AVISO: --out dentro de um checkout mix-webapp — não commitar o relatório.");
  writeFileSync(args.out, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(`Relatório JSON local gravado em: ${args.out} (não commitar se tiver dado da loja)`);
} else {
  console.log("\n--- JSON completo (use --out=arquivo.json para salvar) ---");
  console.log(JSON.stringify(report, null, 2));
}

process.exit(bySeverity.bloqueante > 0 ? 2 : 0);
