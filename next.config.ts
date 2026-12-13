import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import {
  ORDER_TRACKING_HEADERS,
  ORDER_TRACKING_HEADER_SOURCES,
} from "./src/lib/privacyScrub";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  // #636: /meu-pedido carrega o ID do pedido na URL (chave do rastreio
  // sem login) — fora dos buscadores e sem Referer pra fora.
  async headers() {
    return ORDER_TRACKING_HEADER_SOURCES.map((source) => ({
      source,
      headers: ORDER_TRACKING_HEADERS.map((header) => ({ ...header })),
    }));
  },
  // Permite testar o dev server pelo celular na mesma rede (ex: pra
  // validar o gesto nativo de "voltar" em vez de só no navegador do PC).
  allowedDevOrigins: ["192.168.1.28"],
  images: {
    // Custo da Vercel (#459): cada largura × formato de cada foto é uma
    // transformação cobrada. A foto de produto ganha URL nova no Storage
    // quando troca, então 30 dias de cache não seguram foto velha.
    minimumCacheTTL: 2592000,
    formats: ["image/webp"],
    // Larguras que o site usa (levantamento dos `sizes` em 29/11):
    // miniaturas fixas de 20 a 160 px (×2 ou ×3 de densidade) cabem em
    // 48–384; cards de 33vw a 50vw e fotos de 100vw (até 1024 px no
    // desktop) cabem em 640–1920. Saíram 32, 64, 750, 2048 e 3840.
    imageSizes: [48, 96, 128, 256, 384],
    deviceSizes: [640, 828, 1080, 1200, 1920],
    dangerouslyAllowSVG: true,
    remotePatterns: [
      { protocol: "https", hostname: "placehold.co" },
      { protocol: "https", hostname: "firebasestorage.googleapis.com" }, // Para o futuro
    ],
  },
};

// withSentryConfig instrumenta o build (upload de source maps, tunneling
// de erros client-side) — funciona como no-op de config normal quando
// SENTRY_AUTH_TOKEN não está setado (build local/CI sem projeto Sentry
// ainda configurado): o upload de source map é pulado, o resto do build
// segue normal. org/project/authToken reais só existem na Vercel (#82).
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  // O CI valida o build sem enviar telemetria do plugin; o SDK em runtime não muda.
  telemetry: process.env.GITHUB_ACTIONS !== "true",
  widenClientFileUpload: true,
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN,
  },
});
