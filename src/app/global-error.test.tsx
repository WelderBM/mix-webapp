// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import GlobalError from "./global-error";

const { captureException } = vi.hoisted(() => ({
  captureException: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException,
}));

describe("GlobalError", () => {
  beforeEach(() => {
    captureException.mockClear();
  });

  it("renderiza o fallback sem quebrar, mesmo sem Sentry configurado (DSN ausente)", () => {
    const error = Object.assign(new Error("falha simulada"), {
      digest: "abc123",
    });

    render(<GlobalError error={error} />);

    expect(screen.getByText("Algo deu errado")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Recarregar" })
    ).toBeInTheDocument();
  });

  it("exibe título, mensagem e botão Recarregar dentro do alerta", () => {
    render(<GlobalError error={new Error("falha simulada")} />);

    const alerta = within(screen.getByRole("alert"));
    expect(
      alerta.getByRole("heading", { name: "Algo deu errado" })
    ).toBeInTheDocument();
    expect(
      alerta.getByText("Já fomos notificados e vamos corrigir. Tente recarregar a página.")
    ).toBeInTheDocument();
    expect(alerta.getByRole("button", { name: "Recarregar" })).toHaveAttribute(
      "type",
      "button"
    );
  });

  it("chama Sentry.captureException com o erro recebido", () => {
    const error = Object.assign(new Error("falha simulada"), {
      digest: "abc123",
    });

    render(<GlobalError error={error} />);

    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(error);
  });
});
