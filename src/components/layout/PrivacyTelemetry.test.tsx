// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

type BeforeSend = (event: {
  type: string;
  url: string;
  route?: string;
}) => { url: string; route?: string } | null;

const analyticsProps: { beforeSend?: BeforeSend }[] = [];
const speedProps: { beforeSend?: BeforeSend }[] = [];

vi.mock("@vercel/analytics/next", () => ({
  Analytics: (props: { beforeSend?: BeforeSend }) => {
    analyticsProps.push(props);
    return null;
  },
}));
vi.mock("@vercel/speed-insights/next", () => ({
  SpeedInsights: (props: { beforeSend?: BeforeSend }) => {
    speedProps.push(props);
    return null;
  },
}));

import { PrivacyTelemetry } from "./PrivacyTelemetry";

afterEach(cleanup);

describe("PrivacyTelemetry (#636)", () => {
  it("Analytics e SpeedInsights recebem beforeSend que redige o ID do pedido", () => {
    render(<PrivacyTelemetry />);

    for (const props of [analyticsProps.at(-1), speedProps.at(-1)]) {
      expect(props?.beforeSend).toBeTypeOf("function");
      const scrubbed = props?.beforeSend?.({
        type: "pageview",
        url: "https://www.mixnovidades.com/meu-pedido?id=p5txGy0a2KViaz7iPq76&novo=1",
        route: "/meu-pedido/p5txGy0a2KViaz7iPq76",
      });
      expect(JSON.stringify(scrubbed)).not.toContain("p5txGy0a2KViaz7iPq76");
      expect(scrubbed?.url).toContain("id=[redacted]");
    }
  });
});
