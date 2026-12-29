// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { EmptyStoreState } from "./EmptyStoreState";

describe("EmptyStoreState", () => {
  it("apresenta o título de nível 2 e os links na navegação das seções da loja", () => {
    render(<EmptyStoreState />);

    expect(
      screen.getByRole("heading", { level: 2, name: /arrumando a vitrine/i }),
    ).toBeInTheDocument();

    const nav = within(screen.getByRole("navigation", { name: "Seções da loja" }));
    expect(nav.getByRole("link", { name: "Fitas e laços" })).toHaveAttribute("href", "/fitas");
    expect(nav.getByRole("link", { name: "Balões" })).toHaveAttribute("href", "/baloes");
    expect(nav.getByRole("link", { name: "Natura" })).toHaveAttribute("href", "/natura");
  });
});
