// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "./accordion";

describe("Accordion", () => {
  it("respeita a preferência por movimento reduzido no botão, ícone e conteúdo", () => {
    render(
      <Accordion type="single" defaultValue="baloes">
        <AccordionItem value="baloes">
          <AccordionTrigger>Balões</AccordionTrigger>
          <AccordionContent>Tamanhos disponíveis</AccordionContent>
        </AccordionItem>
      </Accordion>,
    );

    const trigger = screen.getByRole("button", { name: "Balões", expanded: true });
    expect(trigger).toHaveClass("motion-reduce:transition-none");
    expect(trigger.querySelector("svg")).toHaveClass("motion-reduce:transition-none");
    expect(screen.getByRole("region", { name: "Balões" })).toHaveClass(
      // `!` porque o seletor data-state da animação tem especificidade maior.
      "motion-reduce:animate-none!",
    );
  });
});
