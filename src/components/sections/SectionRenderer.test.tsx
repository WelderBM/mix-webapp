// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SectionSkeleton } from "./SectionRenderer";

describe("SectionSkeleton", () => {
  afterEach(cleanup);

  it("anuncia o carregamento da seção e mantém o bloco pulsante", () => {
    render(<SectionSkeleton />);

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Carregando seção");
    expect(screen.getByText("Carregando seção…")).toHaveClass("sr-only");
    expect(status).toHaveClass("animate-pulse");
  });
});
