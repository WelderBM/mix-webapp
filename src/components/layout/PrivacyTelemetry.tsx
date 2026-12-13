"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { scrubTelemetryEvent } from "@/lib/privacyScrub";

/**
 * Telemetria da Vercel com scrub do ID do pedido (#636).
 *
 * Wrapper client porque `beforeSend` é função e o layout raiz é Server
 * Component (função não atravessa a fronteira server→client). O mesmo
 * `scrubTelemetryEvent` serve aos dois: Analytics e Speed Insights
 * chamam `beforeSend({ type, url, route? })` antes de enviar.
 */
export function PrivacyTelemetry() {
  return (
    <>
      <Analytics beforeSend={scrubTelemetryEvent} />
      <SpeedInsights beforeSend={scrubTelemetryEvent} />
    </>
  );
}
