// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

describe("TabsContent", () => {
  it("renderiza o painel ativo com foco visível para navegação por teclado", () => {
    const { getByRole } = render(
      <Tabs defaultValue="detalhes">
        <TabsList>
          <TabsTrigger value="detalhes">Detalhes</TabsTrigger>
        </TabsList>
        <TabsContent value="detalhes">Descrição do produto</TabsContent>
      </Tabs>
    );

    const painel = getByRole("tabpanel");
    expect(painel.textContent).toBe("Descrição do produto");
    expect(painel.tabIndex).toBe(0);
    expect(painel.classList).toContain("focus-visible:ring-ring/50");
    expect(painel.classList).toContain("focus-visible:ring-[3px]");
    expect(painel.classList).toContain("focus-visible:outline-1");
  });
});
