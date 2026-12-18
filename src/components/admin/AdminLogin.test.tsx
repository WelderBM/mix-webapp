// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const { loginWithGoogle, signInWithEmailAndPassword } = vi.hoisted(() => ({
  loginWithGoogle: vi.fn(() => new Promise<void>(() => {})),
  signInWithEmailAndPassword: vi.fn(() => new Promise<void>(() => {})),
}));

vi.mock("firebase/auth", () => ({
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ auth: {} }));
vi.mock("@/store/authStore", () => ({
  useAuthStore: (select: (state: { loginWithGoogle: typeof loginWithGoogle }) => unknown) =>
    select({ loginWithGoogle }),
}));

import { AdminLogin } from "./AdminLogin";

describe("AdminLogin (#851)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("associa os rótulos aos campos de e-mail e senha", () => {
    render(<AdminLogin />);
    expect(screen.getByLabelText(/e-mail/i)).toHaveProperty("type", "email");
    expect(screen.getByLabelText(/senha/i)).toHaveProperty("type", "password");
  });

  it("informa que está abrindo o Google e desabilita o botão", () => {
    render(<AdminLogin />);
    fireEvent.click(screen.getByRole("button", { name: "Google" }));

    expect(loginWithGoogle).toHaveBeenCalledTimes(1);
    const button = screen.getByRole("button", { name: "Abrindo o Google…" });
    expect(button).toHaveProperty("disabled", true);
  });

  it("informa que está conferindo o acesso enquanto aguarda o login", () => {
    render(<AdminLogin />);
    fireEvent.change(screen.getByLabelText(/e-mail/i), {
      target: { value: "teste@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/senha/i), {
      target: { value: "senha-teste" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Acessar Painel" }));

    expect(signInWithEmailAndPassword).toHaveBeenCalledTimes(1);
    const button = screen.getByRole("button", { name: "Conferindo seu acesso…" });
    expect(button).toHaveProperty("disabled", true);
    expect(screen.queryByText(/validando/i)).toBeNull();
  });
});
