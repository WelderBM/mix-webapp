// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { HomeTrustBlocks } from "./HomeTrustBlocks";
import { STORE_ADDRESS } from "@/lib/storeAddress";

describe("HomeTrustBlocks", () => {
  it("renderiza a seção Como comprar com lista ordenada de 3 passos", () => {
    render(<HomeTrustBlocks />);

    const section = screen.getByRole("region", { name: "Como comprar" });
    const heading = within(section).getByRole("heading", {
      level: 2,
      name: "Como comprar",
    });
    expect(heading).toBeInTheDocument();

    const orderedList = within(section).getByRole("list");
    expect(orderedList.tagName).toBe("OL");

    const items = within(orderedList).getAllByRole("listitem");
    expect(items).toHaveLength(3);

    expect(items[0]).toHaveTextContent(/Escolhe no site/i);
    expect(items[0]).toHaveTextContent(/catálogo/i);

    expect(items[1]).toHaveTextContent(/Confirma no WhatsApp/i);
    expect(items[1]).toHaveTextContent(/retirada ou entrega/i);

    expect(items[2]).toHaveTextContent(/Pix ou dinheiro/i);
    expect(items[2]).toHaveTextContent(
      new RegExp(`retira na loja ou recebe em ${STORE_ADDRESS.city}`, "i")
    );
  });

  it("renderiza a seção Por que a Mix com história desde 2003 e diferenciais", () => {
    render(<HomeTrustBlocks />);

    const section = screen.getByRole("region", { name: "Por que a Mix" });
    const heading = within(section).getByRole("heading", {
      level: 2,
      name: "Por que a Mix",
    });
    expect(heading).toBeInTheDocument();

    expect(section).toHaveTextContent(/desde 2003/i);
    expect(section).toHaveTextContent(/mais de 23 anos/i);
    expect(section).toHaveTextContent(STORE_ADDRESS.street);
    expect(section).toHaveTextContent(STORE_ADDRESS.neighborhood);
    expect(section).toHaveTextContent(/Retirada na loja/i);
    expect(section).toHaveTextContent(
      new RegExp(`Entrega em ${STORE_ADDRESS.city}`, "i")
    );
    expect(section).toHaveTextContent(/Atendimento pelo WhatsApp/i);
  });

  it("respeita as regras de comunicação da Mix (sem 22 anos, urgência inventada ou promessa de desconto)", () => {
    const { container } = render(<HomeTrustBlocks />);
    const fullText = container.textContent ?? "";

    expect(fullText).not.toMatch(/22 anos/i);
    expect(fullText).not.toMatch(/só hoje/i);
    expect(fullText).not.toMatch(/últimas unidades/i);
    expect(fullText).not.toMatch(/tudo em promoção/i);
    expect(fullText).not.toMatch(/desconto|à vista|mais barato|preço menor/i);
    expect(fullText).not.toMatch(/criança|infantil/i);
    expect(container.innerHTML).not.toMatch(/purple|violet|pink|fuchsia|rose/i);
  });
});
