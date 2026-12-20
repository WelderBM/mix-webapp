// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { updateDoc } from "firebase/firestore";
import { SuperAdminZone } from "./SuperAdminZone";

vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/store/authStore", () => ({
  useAuthStore: () => ({ user: { email: "dona@exemplo.com" } }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/migrateCategories", () => ({ migrateCategories: vi.fn() }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name) => name),
  doc: vi.fn((_db, name, id) => `${name}/${id}`),
  onSnapshot: vi.fn((ref, callback) => {
    if (ref === "whitelisted_staff") {
      callback({
        docs: [
          {
            id: "funcionaria@exemplo.com",
            data: () => ({
              active: true,
              addedAt: "2026-12-01T12:00:00Z",
              addedBy: "dona@exemplo.com",
              role: "staff",
            }),
          },
        ],
      });
    } else if (ref === "settings/general") {
      callback({ exists: () => true, data: () => ({}) });
    }
    return vi.fn();
  }),
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
  updateDoc: vi.fn(),
  getDoc: vi.fn(),
}));

describe("SuperAdminZone", () => {
  it("sinaliza as três ações como ocupadas apenas enquanto salva o domínio", async () => {
    render(<SuperAdminZone />);
    const buttons = ["Salvar", "Autorizar", "Rodar Migração"].map((name) =>
      screen.getByRole("button", { name }),
    );
    const status = screen.getByRole("status");
    function expectIdle() {
      for (const button of buttons) {
        expect(button).toHaveAttribute("aria-busy", "false");
        expect(button).toBeEnabled();
      }
      expect(screen.getByRole("status")).toBe(status);
      expect(status.textContent).toBe("");
    }

    expectIdle();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(updateDoc).mockReturnValueOnce(gate);
    try {
      fireEvent.click(buttons[0]);
      expect(updateDoc).toHaveBeenCalledOnce();
      for (const button of buttons) {
        expect(button).toHaveAttribute("aria-busy", "true");
        expect(button).toBeDisabled();
      }
      expect(screen.getByRole("status")).toBe(status);
      expect(status.textContent).toBe("Processando…");
      expect(status).toHaveClass("sr-only");
    } finally {
      await act(async () => {
        release();
        await gate;
      });
    }
    expectIdle();
  });

  it("identifica pelo e-mail de quem será removido o acesso", () => {
    render(<SuperAdminZone />);
    expect(
      screen.getByRole("button", {
        name: /remover acesso de funcionaria@exemplo\.com/i,
      }),
    ).toBeInTheDocument();
  });
});
