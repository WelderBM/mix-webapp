/**
 * Scrubbing de privacidade (#636): o ID do pedido é a chave de acesso ao
 * rastreio sem login (`/meu-pedido?id=<id>` e `/meu-pedido/<id>`), então ele
 * não pode sair do navegador/servidor em telemetria — Sentry, Vercel
 * Analytics e Speed Insights recebem a URL/evento já com o ID redigido.
 *
 * As funções são puras e sem dependência de SDK para poderem ser testadas
 * isoladas e reusadas nos três destinos.
 */

export const REDACTED = "[redacted]";

/**
 * Headers das rotas de rastreio: fora dos buscadores e sem vazar a URL
 * (com o ID) no `Referer` de links/recursos externos. Aplicados via
 * `headers()` no next.config.ts e espelhados no metadata do layout de
 * `/meu-pedido` (meta robots/referrer para quem lê o HTML).
 */
export const ORDER_TRACKING_HEADERS = [
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Referrer-Policy", value: "no-referrer" },
] as const;

/** `:path*` casa zero ou mais segmentos: cobre `/meu-pedido` e `/meu-pedido/<id>`. */
export const ORDER_TRACKING_HEADER_SOURCES = ["/meu-pedido/:path*"] as const;

const ID_PARAM = "(?:order_?id|pedido_?id|id)";

/**
 * Redige o ID do pedido de qualquer texto que possa conter a URL de
 * rastreio (mensagem de erro, breadcrumb, transaction, stack frame…):
 * - `/meu-pedido/<id>` e a forma codificada `/meu-pedido%2F<id>`
 * - `/meu-pedido?...&id=<id>` (id em qualquer posição da query)
 * - caminho do documento no Firestore `orders/<id>` (erros do SDK)
 * - `"id": "<id>"` / `"orderId": "<id>"` em JSON serializado
 * - `ID - <id>` / `ID: <id>` (formato da mensagem do pedido)
 * O resto do texto (outros parâmetros, hash, rota) é preservado.
 */
export function scrubOrderIdFromText(text: string): string {
  let result = text
    .replace(new RegExp(`(meu-pedido(?:/|%2f))[^\\s/?#"'<>\\]]+`, "gi"), `$1${REDACTED}`)
    .replace(/(\borders\/)[A-Za-z0-9_-]{4,}/g, `$1${REDACTED}`)
    .replace(new RegExp(`("(${ID_PARAM})"\\s*:\\s*")[^"]*"`, "gi"), `$1${REDACTED}"`)
    .replace(/(\bID\s*[-:]\s*)[A-Za-z0-9_-]{4,}/g, `$1${REDACTED}`);
  if (/meu-pedido/i.test(result)) {
    result = result
      .replace(new RegExp(`([?&](${ID_PARAM})=)[^&\\s"'<>#]+`, "gi"), `$1${REDACTED}`)
      .replace(new RegExp(`((?:%3f|%26)(${ID_PARAM})%3d)[^&\\s"'<>#%]+`, "gi"), `$1${REDACTED}`);
  }
  return result;
}

/** URL absoluta ou relativa de telemetria, com o ID do pedido redigido. */
export function scrubOrderIdFromUrl(url: string): string {
  return scrubOrderIdFromText(url);
}

type TelemetryEvent = { url: string; route?: string };

/**
 * `beforeSend` do Vercel Analytics e do Speed Insights: mesmo formato
 * `{ type, url, route? }` nos dois. Devolve cópia com url/route limpas;
 * o evento original não é mutado.
 */
export function scrubTelemetryEvent<T extends TelemetryEvent>(event: T): T {
  return {
    ...event,
    url: scrubOrderIdFromUrl(event.url),
    ...(event.route != null
      ? { route: scrubOrderIdFromUrl(event.route) }
      : {}),
  };
}

// Chaves cujo valor é, por si só, identificador sensível (o valor não
// contém "meu-pedido", então o scrub de texto não pegaria). `event_id`,
// `span_id` e `trace_id` do Sentry NÃO entram: são IDs de telemetria.
const SENSITIVE_KEYS = new Set([
  "id",
  "orderid",
  "pedidoid",
  "userid",
  "cookie",
  "setcookie",
  "authorization",
]);

// Chaves de query solta (sem a rota junto): `request.query_string` do
// Sentry e `http.query` de span vêm como "id=<id>&novo=1".
const QUERY_KEYS = new Set(["querystring", "query", "httpquery", "urlquery", "httpquerystring"]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_.]/g, "");
}

function scrubQueryString(query: string): string {
  return query.replace(
    new RegExp(`(^|[?&])(${ID_PARAM})=[^&\\s"'<>#]*`, "gi"),
    `$1$2=${REDACTED}`
  );
}

function scrubValue(value: unknown, key: string | null, seen: WeakSet<object>): unknown {
  if (typeof value === "number" || typeof value === "boolean") {
    return key != null && SENSITIVE_KEYS.has(normalizeKey(key)) ? REDACTED : value;
  }
  if (typeof value === "string") {
    if (key != null) {
      const normalized = normalizeKey(key);
      if (SENSITIVE_KEYS.has(normalized)) return REDACTED;
      if (QUERY_KEYS.has(normalized)) {
        return scrubOrderIdFromText(scrubQueryString(value));
      }
    }
    return scrubOrderIdFromText(value);
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return value;
    seen.add(value);
    for (let i = 0; i < value.length; i++) {
      value[i] = scrubValue(value[i], key, seen);
    }
    return value;
  }
  if (value != null && typeof value === "object") {
    if (seen.has(value)) return value;
    seen.add(value);
    const record = value as Record<string, unknown>;
    for (const [entryKey, entryValue] of Object.entries(record)) {
      record[entryKey] = scrubValue(entryValue, entryKey, seen);
    }
    return value;
  }
  return value;
}

/**
 * Scrub recursivo de um evento/breadcrumb/span do Sentry: toda string do
 * objeto (request.url, transaction, breadcrumbs, exception, extra, tags,
 * spans, headers…) passa pelo scrub de texto, e valores sob chaves
 * sensíveis (`id`, `orderId`, `cookie`, `authorization`…) são redigidos
 * inteiros. Muta e devolve o próprio evento, como os hooks do Sentry
 * esperam; ciclos são ignorados via WeakSet.
 */
export function scrubSentryEvent<T>(event: T): T {
  return scrubValue(event, null, new WeakSet()) as T;
}
