// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

vi.mock("firebase/firestore", () => ({
  doc: vi.fn(),
  getDoc: vi.fn().mockResolvedValue({ exists: () => false }),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/orderTracking", () => ({
  groupInviteSeen: () => false,
  markGroupInviteSeen: vi.fn(),
}));

import { GROUP_INVITE_DELAY_MS, GroupInvite } from "./GroupInvite";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("GroupInvite (#924)", () => {
  it("avisa sobre a nova aba e identifica o botão de fechar após o atraso", async () => {
    vi.useFakeTimers();
    render(<GroupInvite />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(GROUP_INVITE_DELAY_MS);
    });

    expect(screen.getByRole("button", { name: "Entrar no grupo (abre em nova aba)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Fechar convite" })).toBeTruthy();
  });
});
