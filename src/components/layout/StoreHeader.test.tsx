// @vitest-environment happy-dom
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("./StoreStatusBadge", () => ({
  StoreStatusBadge: () => <span data-testid="store-status">Aberto agora</span>,
}));
vi.mock("../ui/SafeImage", () => ({
  SafeImage: ({
    alt,
    src,
    className,
    sizes,
  }: {
    alt: string;
    src?: string;
    className?: string;
    sizes?: string;
  }) => (
    <span
      role="img"
      aria-label={alt}
      data-src={src}
      data-sizes={sizes}
      className={className}
    />
  ),
}));

const splitClasses = (value: string | null | undefined) =>
  (value ?? "").trim().split(/\s+/).filter(Boolean);

import { StoreHeader } from "./StoreHeader";

afterEach(cleanup);

describe("StoreHeader (#670)", () => {
  it.each(["/baloes", "/fitas", "/categoria/presentes"])(
    "em %s (compact) some no celular (<md) e mantém faixa no desktop sem h1",
    (path) => {
      pathname = path;
      const { container } = render(<StoreHeader compact />);
      const wrapperClasses = (
        container.firstElementChild?.getAttribute("class") ?? ""
      ).split(/\s+/);
      expect(wrapperClasses).toContain("hidden");
      expect(wrapperClasses).toContain("md:block");
      // querySelector (não queryByRole): display:none tiraria um h1 indevido
      // da árvore acessível e o teste passaria falso (menor do cross-review).
      expect(container.querySelector("h1")).toBeNull();
      // A faixa continua no DOM para o desktop: foto e badge presentes.
      expect(container.querySelector('[role="img"]')).toBeTruthy();
      expect(screen.getByTestId("store-status")).toBeTruthy();
      expect(
        screen.queryByRole("link", { name: /Chamar no WhatsApp/i })
      ).toBeNull();
      expect(screen.queryByRole("link", { name: /Ver produtos/i })).toBeNull();
    }
  );

  it("na Home (não compact) mantém o cartão completo visível no celular e com h1", () => {
    pathname = "/";
    const { container } = render(<StoreHeader />);
    const wrapperClasses = (
      container.firstElementChild?.getAttribute("class") ?? ""
    ).split(/\s+/);
    expect(wrapperClasses).not.toContain("hidden");
    expect(wrapperClasses).not.toContain("md:block");
    expect(
      screen.getByRole("heading", { level: 1, name: "Mix Novidades" })
    ).toBeTruthy();
    expect(
      screen.getByRole("img", {
        name: "Fachada da loja de presentes Mix Novidades",
      })
    ).toBeTruthy();
    expect(screen.getByTestId("store-status")).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: "Chamar no WhatsApp (abre em nova aba)",
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: "Doutor Sílvio Botelho, Boa Vista - RR (abre em nova aba)",
      })
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ver produtos/i })).toBeTruthy();
  });
});

describe("StoreHeader — enquadramento desktop e mobile do hero (#631)", () => {
  it("na Home trava o enquadramento desktop (>850px) focado na fachada da Mix sem trocar a foto real", () => {
    pathname = "/";
    render(<StoreHeader />);
    const img = screen.getByRole("img", {
      name: "Fachada da loja de presentes Mix Novidades",
    });
    expect(img.getAttribute("data-src")).toBe("/loja-fachada.webp");
    // sizes compensa o zoom desktop (até 1.30x em >=1152px ≈ 728px), evitando upsampling
    expect(img.getAttribute("data-sizes")).toBe(
      "(min-width: 1152px) 730px, (min-width: 768px) 65vw, 100vw"
    );

    const imgClasses = splitClasses(img.getAttribute("class"));
    const frameClasses = splitClasses(img.parentElement?.getAttribute("class"));

    // Janela desktop alta (evita retorno ao corte ~2.3:1 que cortava letreiro/toldos)
    expect(frameClasses).toEqual(
      expect.arrayContaining([
        "overflow-hidden",
        "md:aspect-auto",
        "md:min-h-[320px]",
        "lg:min-h-[340px]",
        "xl:min-h-[360px]",
        "md:h-full",
      ])
    );
    expect(frameClasses).not.toContain("md:min-h-[240px]");
    expect(frameClasses).not.toContain("lg:min-h-[220px]");

    // Foco e zoom desktop na fachada Mix (sem object-bottom e com hover consistente)
    expect(imgClasses).toEqual(
      expect.arrayContaining([
        "object-cover",
        "md:object-[42%_35%]",
        "md:origin-[48%_32%]",
        "md:scale-[1.18]",
        "md:hover:scale-[1.23]",
        "lg:scale-[1.28]",
        "lg:hover:scale-[1.33]",
        "xl:scale-[1.30]",
        "xl:hover:scale-[1.35]",
      ])
    );
    expect(imgClasses).not.toContain("md:object-bottom");
  });

  it("na Home preserva byte a byte as classes base do mobile (<md / 360px)", () => {
    pathname = "/";
    render(<StoreHeader />);
    const img = screen.getByRole("img", {
      name: "Fachada da loja de presentes Mix Novidades",
    });
    const imgClasses = splitClasses(img.getAttribute("class"));
    const frameClasses = splitClasses(img.parentElement?.getAttribute("class"));

    expect(frameClasses).toEqual(
      expect.arrayContaining([
        "aspect-[3/2]",
        "relative",
        "w-full",
        "overflow-hidden",
      ])
    );
    expect(imgClasses).toEqual(
      expect.arrayContaining([
        "h-full",
        "w-full",
        "object-cover",
        "object-[50%_30%]",
        "hover:scale-105",
      ])
    );
    // Igualdade exata das classes que se aplicam em <md (captura sm:*, max-md:*, etc.)
    const nonDesktopFrameClasses = frameClasses
      .filter((c) => !/^(md|lg|xl|2xl):/.test(c))
      .sort();
    expect(nonDesktopFrameClasses).toEqual([
      "aspect-[3/2]",
      "bg-[#FDECEC]",
      "order-1",
      "overflow-hidden",
      "relative",
      "w-full",
    ]);
    const nonDesktopImgClasses = imgClasses
      .filter((c) => !/^(md|lg|xl|2xl):/.test(c))
      .sort();
    expect(nonDesktopImgClasses).toEqual([
      "duration-700",
      "h-full",
      "hover:scale-105",
      "object-[50%_30%]",
      "object-cover",
      "transition-transform",
      "w-full",
    ]);
    // Nenhum zoom/origin sem prefixo de breakpoint vaza para o mobile aprovado
    expect(imgClasses.some((c) => /^scale-/.test(c))).toBe(false);
    expect(imgClasses.some((c) => /^origin-/.test(c))).toBe(false);
    expect(
      imgClasses.filter(
        (c) =>
          /(?:^|:)(?:scale|origin)-/.test(c) &&
          c !== "hover:scale-105" &&
          !/^(md|lg|xl):/.test(c)
      )
    ).toEqual([]);
  });

  it("no modo compact não aplica o zoom do hero da Home", () => {
    pathname = "/fitas";
    const { container } = render(<StoreHeader compact />);
    const img = container.querySelector('[role="img"]');
    expect(img).toBeTruthy();
    expect(img?.getAttribute("data-sizes")).toBe(
      "(min-width: 1152px) 560px, (min-width: 768px) 50vw, 100vw"
    );
    const imgClasses = splitClasses(img?.getAttribute("class"));
    expect(imgClasses).toContain("object-[50%_90%]");
    expect(imgClasses).not.toContain("md:scale-[1.18]");
    expect(imgClasses).not.toContain("md:origin-[48%_32%]");
    expect(
      imgClasses.some((c) => /^(md|lg|xl|2xl):.*(?:scale-|origin-)/.test(c))
    ).toBe(false);
    expect(
      imgClasses.filter((c) => /(?:^|:)(?:scale|origin)-/.test(c))
    ).toEqual(["hover:scale-105"]);
  });
});
