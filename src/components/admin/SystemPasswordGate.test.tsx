// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SystemPasswordPrompt } from "./SystemPasswordGate";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("mostra a conferência da senha até a resposta liberar o acesso", async () => {
  let resolveFetch!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    resolveFetch = resolve;
  });
  vi.stubGlobal("fetch", vi.fn(() => pending));
  const onUnlocked = vi.fn();

  render(
    <SystemPasswordPrompt open onOpenChange={vi.fn()} onUnlocked={onUnlocked} />
  );

  fireEvent.change(screen.getByPlaceholderText("Senha do sistema"), {
    target: { value: "teste" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

  const button = screen.getByRole("button", { name: "Conferindo a senha…" });
  expect(button.textContent).toBe("Conferindo a senha…");
  expect(onUnlocked).not.toHaveBeenCalled();

  resolveFetch(Response.json({ ok: true }, { status: 200 }));
  await waitFor(() => expect(onUnlocked).toHaveBeenCalledTimes(1));
});
