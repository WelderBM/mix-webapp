// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NaturaBanner } from "./NaturaBanner";

afterEach(cleanup);

describe("NaturaBanner", () => {
  it("permite consultar a disponibilidade por clique, Enter e Espaço", () => {
    const onClick = vi.fn();
    render(<NaturaBanner onClick={onClick} />);

    const banner = screen.getByRole("button", { name: /consultar disponibilidade/i });
    expect(banner.tabIndex).toBe(0);
    expect(banner.classList.contains("cursor-pointer")).toBe(true);

    fireEvent.click(banner);
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(banner, { key: "Enter" });
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(fireEvent.keyDown(banner, { key: " " })).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("é apenas informativo sem onClick", () => {
    const { container } = render(<NaturaBanner />);
    const banner = container.firstElementChild!;

    expect(screen.queryByRole("button")).toBeNull();
    expect(banner.hasAttribute("tabindex")).toBe(false);
    expect(banner.hasAttribute("aria-label")).toBe(false);
    expect(banner.classList.contains("cursor-pointer")).toBe(false);
  });
});
