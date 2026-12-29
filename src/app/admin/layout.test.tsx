// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminLayout, { metadata } from "./layout";

describe("AdminLayout", () => {
  it("define noindex e nofollow para o painel", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it("renderiza os filhos dentro do contêiner do admin", () => {
    render(<AdminLayout><span>Pedidos</span></AdminLayout>);

    expect(screen.getByText("Pedidos").closest("div.contents[data-mix-admin]")).not.toBeNull();
  });
});
