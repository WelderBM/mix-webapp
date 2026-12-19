// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Directory } from "./Directory";

const { getDocs, getDoc } = vi.hoisted(() => ({ getDocs: vi.fn(), getDoc: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  getDocs,
  getDoc,
}));

it("anuncia a consulta de código ou nome enquanto as leituras estão pendentes", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  getDocs.mockReturnValueOnce(gate.then(() => ({ docs: [] })));
  getDoc.mockReturnValueOnce(gate.then(() => ({ data: () => undefined })));

  try {
    render(<Directory />);
    const button = screen.getByRole("button", { name: "Consultar código ou nome" });
    expect(button).toHaveAttribute("aria-busy", "false");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Consultando código ou nome…");
    expect(status).toHaveClass("sr-only");
  } finally {
    await act(async () => { release(); });
  }

  expect(screen.getByRole("button", { name: "Atualizar consulta" })).toHaveAttribute("aria-busy", "false");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
