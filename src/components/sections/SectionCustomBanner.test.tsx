// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { StoreSection } from "@/types";
import { SectionCustomBanner } from "./SectionCustomBanner";

const section: StoreSection = {
  id: "fitas",
  title: "Fitas",
  type: "custom_banner",
  width: "full",
  source: { mode: "manual", productIds: [] },
  isActive: true,
  bannerUrl: "/fitas.jpg",
  bannerLink: "https://example.com/fitas",
};

describe("SectionCustomBanner", () => {
  afterEach(cleanup);

  it("avisa no nome acessível que o link externo abre em nova aba", () => {
    render(<SectionCustomBanner section={section} />);

    const link = screen.getByRole("link", {
      name: `${section.title} (abre em nova aba)`,
    });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("mantém apenas o título no link interno e abre na mesma aba", () => {
    render(<SectionCustomBanner section={{ ...section, bannerLink: "/fitas" }} />);

    const link = screen.getByRole("link", { name: section.title });
    expect(link).not.toHaveAttribute("target");
    expect(link).not.toHaveAttribute("rel");
  });
});
