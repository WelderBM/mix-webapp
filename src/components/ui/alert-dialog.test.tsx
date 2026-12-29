// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "./alert-dialog";

describe("AlertDialogContent", () => {
  it("limita a altura à tela e permite rolagem vertical interna", () => {
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Remover item?</AlertDialogTitle>
          <AlertDialogDescription>O item sairá do carrinho.</AlertDialogDescription>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const classes = screen.getByRole("alertdialog").classList;
    expect(classes).toContain("max-h-[calc(100dvh-2rem)]");
    expect(classes).toContain("overflow-y-auto");
  });
});
