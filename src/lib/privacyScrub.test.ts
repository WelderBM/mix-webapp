import { describe, expect, it } from "vitest";
import {
  ORDER_TRACKING_HEADERS,
  ORDER_TRACKING_HEADER_SOURCES,
  REDACTED,
  scrubOrderIdFromText,
  scrubOrderIdFromUrl,
  scrubSentryEvent,
  scrubTelemetryEvent,
} from "./privacyScrub";

const ORDER_ID = "p5txGy0a2KViaz7iPq76";

describe("scrubOrderIdFromUrl (#636)", () => {
  it("redige id na query de /meu-pedido preservando os outros parâmetros", () => {
    expect(
      scrubOrderIdFromUrl(
        `https://www.mixnovidades.com/meu-pedido?id=${ORDER_ID}&novo=1`
      )
    ).toBe(`https://www.mixnovidades.com/meu-pedido?id=${REDACTED}&novo=1`);
    expect(scrubOrderIdFromUrl(`/meu-pedido?novo=1&id=${ORDER_ID}#status`)).toBe(
      `/meu-pedido?novo=1&id=${REDACTED}#status`
    );
  });

  it("redige id no caminho /meu-pedido/<id>", () => {
    expect(scrubOrderIdFromUrl(`/meu-pedido/${ORDER_ID}`)).toBe(
      `/meu-pedido/${REDACTED}`
    );
    expect(
      scrubOrderIdFromUrl(`https://www.mixnovidades.com/meu-pedido/${ORDER_ID}?novo=1`)
    ).toBe(`https://www.mixnovidades.com/meu-pedido/${REDACTED}?novo=1`);
  });

  it("não mexe em URL sem ID de pedido", () => {
    expect(scrubOrderIdFromUrl("/meu-pedido")).toBe("/meu-pedido");
    expect(scrubOrderIdFromUrl("/produto/abc123?cor=vermelho")).toBe(
      "/produto/abc123?cor=vermelho"
    );
    expect(scrubOrderIdFromUrl("https://www.mixnovidades.com/fitas")).toBe(
      "https://www.mixnovidades.com/fitas"
    );
  });
});

describe("scrubOrderIdFromText (#636)", () => {
  it("redige URL de rastreio embutida em mensagem de erro", () => {
    const text = `Falha ao abrir https://www.mixnovidades.com/meu-pedido?id=${ORDER_ID} (timeout)`;
    expect(scrubOrderIdFromText(text)).not.toContain(ORDER_ID);
    expect(scrubOrderIdFromText(text)).toContain(`id=${REDACTED}`);
  });

  it("redige caminho orders/<id> do Firestore e ID - <id>", () => {
    expect(
      scrubOrderIdFromText(`No document: projects/x/documents/orders/${ORDER_ID}`)
    ).toBe(`No document: projects/x/documents/orders/${REDACTED}`);
    expect(scrubOrderIdFromText(`Acompanhe seu pedido (ID - ${ORDER_ID})`)).toBe(
      `Acompanhe seu pedido (ID - ${REDACTED})`
    );
  });

  it("redige id/orderId em JSON serializado", () => {
    expect(scrubOrderIdFromText(`{"orderId":"${ORDER_ID}","novo":1}`)).toBe(
      `{"orderId":"${REDACTED}","novo":1}`
    );
  });
});

describe("scrubTelemetryEvent — Analytics/SpeedInsights beforeSend (#636)", () => {
  it("limpa url e route sem mutar o evento original", () => {
    const event = {
      type: "vital" as const,
      url: `https://www.mixnovidades.com/meu-pedido?id=${ORDER_ID}`,
      route: `/meu-pedido/${ORDER_ID}`,
    };
    const scrubbed = scrubTelemetryEvent(event);
    expect(scrubbed.url).toBe(
      `https://www.mixnovidades.com/meu-pedido?id=${REDACTED}`
    );
    expect(scrubbed.route).toBe(`/meu-pedido/${REDACTED}`);
    expect(event.url).toContain(ORDER_ID);
    expect(JSON.stringify(scrubbed)).not.toContain(ORDER_ID);
  });

  it("evento de outra página passa intacto", () => {
    const event = { type: "pageview" as const, url: "https://www.mixnovidades.com/fitas" };
    expect(scrubTelemetryEvent(event)).toEqual(event);
  });
});

describe("scrubSentryEvent (#636)", () => {
  it("redige o valor inteiro de Set-Cookie", () => {
    const headers = { "Set-Cookie": "sessao=segredo; Path=/; HttpOnly" };
    const event = scrubSentryEvent({ request: { headers } });
    expect(event.request.headers["Set-Cookie"]).toBe(REDACTED);
  });

  it("redige id e orderId numéricos e preserva números não sensíveis", () => {
    const extra = { id: 987654321, orderId: 123456, status: 200 };
    expect(scrubSentryEvent({ extra }).extra).toEqual({
      id: REDACTED, orderId: REDACTED, status: 200,
    });
  });

  it("redige booleanos somente sob chaves sensíveis", () => {
    expect(scrubSentryEvent({ id: false, novo: true })).toEqual({
      id: REDACTED, novo: true,
    });
  });

  it("nenhuma string do evento contém o ID do pedido", () => {
    const event = {
      event_id: "sentry-event-id-preservado",
      transaction: `/meu-pedido/${ORDER_ID}`,
      message: `Erro em /meu-pedido?id=${ORDER_ID}`,
      request: {
        url: `https://www.mixnovidades.com/meu-pedido?id=${ORDER_ID}&novo=1`,
        query_string: `id=${ORDER_ID}&novo=1`,
        headers: {
          Referer: `https://www.mixnovidades.com/meu-pedido?id=${ORDER_ID}`,
          Cookie: "sessao=segredo",
          Authorization: "Bearer segredo",
        },
      },
      breadcrumbs: [
        {
          category: "navigation",
          data: { from: "/", to: `/meu-pedido?id=${ORDER_ID}` },
        },
        { category: "fetch", data: { url: `/meu-pedido/${ORDER_ID}` } },
      ],
      exception: {
        values: [
          { type: "Error", value: `orders/${ORDER_ID} não encontrado` },
        ],
      },
      extra: { orderId: ORDER_ID, id: ORDER_ID, novo: "1" },
      spans: [
        {
          span_id: "span-preservado",
          trace_id: "trace-preservado",
          description: `GET /meu-pedido?id=${ORDER_ID}`,
          data: { "http.query": `id=${ORDER_ID}` },
        },
      ],
    };

    const scrubbed = scrubSentryEvent(event);

    expect(JSON.stringify(scrubbed)).not.toContain(ORDER_ID);
    expect(JSON.stringify(scrubbed)).not.toContain("segredo");
    expect(scrubbed.event_id).toBe("sentry-event-id-preservado");
    expect(scrubbed.spans[0].span_id).toBe("span-preservado");
    expect(scrubbed.spans[0].trace_id).toBe("trace-preservado");
    expect(scrubbed.request.query_string).toBe(`id=${REDACTED}&novo=1`);
    expect(scrubbed.extra.novo).toBe("1");
  });

  it("tolera ciclo no objeto do evento", () => {
    const event: Record<string, unknown> = {
      request: { url: `/meu-pedido?id=${ORDER_ID}` },
    };
    event.self = event;
    expect(() => scrubSentryEvent(event)).not.toThrow();
    expect((event.request as { url: string }).url).toBe(
      `/meu-pedido?id=${REDACTED}`
    );
  });
});

describe("headers de rastreio (#636)", () => {
  it("noindex + no-referrer só nas rotas meu-pedido", () => {
    expect(ORDER_TRACKING_HEADER_SOURCES).toEqual(["/meu-pedido/:path*"]);
    expect(ORDER_TRACKING_HEADERS).toContainEqual({
      key: "X-Robots-Tag",
      value: "noindex, nofollow",
    });
    expect(ORDER_TRACKING_HEADERS).toContainEqual({
      key: "Referrer-Policy",
      value: "no-referrer",
    });
  });
});

describe("variantes de URL do rastreio (#636 revisão)", () => {
  it("redige barra final, id repetido e forma codificada com parâmetros antes", () => {
    expect(scrubOrderIdFromUrl(`/meu-pedido/?id=${ORDER_ID}`)).not.toContain(ORDER_ID);
    expect(scrubOrderIdFromUrl(`/meu-pedido?id=${ORDER_ID}&id=outro123`)).not.toContain("outro123");
    expect(scrubOrderIdFromUrl(`/meu-pedido%3Fnovo%3D1%26id%3D${ORDER_ID}`)).not.toContain(ORDER_ID);
  });
  it("redige query solta sob url.query e http.query_string", () => {
    const e = scrubSentryEvent({ spans: [{ data: { "url.query": `id=${ORDER_ID}&novo=1`, "http.query_string": `id=${ORDER_ID}` } }] });
    expect(JSON.stringify(e)).not.toContain(ORDER_ID);
  });
});
