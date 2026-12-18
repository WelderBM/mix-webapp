// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Tag } from "@/types/tag";
import { TagManager } from "./TagManager";

vi.mock("firebase/firestore", () => ({}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("sonner", () => ({ toast: {} }));

const tag: Tag = { id: "dia-das-maes", name: "Dia das Mães", order: 0, active: true };

describe("TagManager — nomes acessíveis dos botões", () => {
  it("identifica a tag nas ações de renomear, apagar, salvar e cancelar", () => {
    render(<TagManager tags={[tag]} />);

    const renomear = screen.getByRole("button", { name: "Renomear a tag Dia das Mães" });
    expect(screen.getByRole("button", { name: "Apagar a tag Dia das Mães" })).toBeInTheDocument();

    fireEvent.click(renomear);

    expect(screen.getByRole("button", { name: "Salvar novo nome da tag Dia das Mães" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar renomear a tag Dia das Mães" })).toBeInTheDocument();
  });

  it("nomeia as ações de criar e cancelar uma nova tag", () => {
    render(<TagManager tags={[tag]} />);

    fireEvent.click(screen.getByRole("button", { name: "Nova tag" }));

    expect(screen.getByRole("button", { name: "Criar a nova tag" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar nova tag" })).toBeInTheDocument();
  });
});
