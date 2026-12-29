// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Button } from "./button";

it("mantém as transições do Button e as desativa quando o usuário prefere movimento reduzido", () => {
  const { getByRole } = render(<Button>Comprar</Button>);
  const button = getByRole("button", { name: "Comprar" });

  expect(button.classList).toContain("transition-all");
  expect(button.classList).toContain("motion-reduce:transition-none");
});
