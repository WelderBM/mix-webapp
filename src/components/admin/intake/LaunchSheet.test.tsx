// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { IntakeItem } from "@/types/intake";
import { LaunchSheet } from "./LaunchSheet";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@/lib/intake/draft", () => ({
  DRAFT_VERSION: 1,
  loadDraft: vi.fn().mockResolvedValue(null),
  deleteDraft: vi.fn().mockResolvedValue(undefined),
  saveDraft: vi.fn().mockResolvedValue(undefined),
  saveDraftPhotos: vi.fn().mockResolvedValue(undefined),
  isWorthSaving: vi.fn().mockReturnValue(false),
}));
vi.mock("@/lib/imageSearch/client", () => ({
  imageSearchEnabled: vi.fn().mockResolvedValue(false),
}));
vi.mock("@/components/admin/ImageSearchDialog", () => ({
  ImageSearchDialog: () => null,
}));
vi.mock("@/lib/intake/actions", () => ({
  setIntakeStatus: vi.fn(() => new Promise<void>(() => {})),
}));

const item: IntakeItem = {
  id: "vela",
  source: "noturno",
  sourceCode: "123",
  sourceRef: null,
  ean: null,
  rawName: "Vela de aniversário",
  name: "Vela de aniversário",
  family: null,
  brandRaw: null,
  brand: null,
  stock: 1,
  unitCost: 1,
  flags: [],
  suggestedStatus: "candidato",
  priority: 1,
  isCoreFamily: false,
  suggestedCategoryKey: null,
  suggestedType: "STANDARD_ITEM",
  suggestedUnit: "un",
  packQty: null,
  packEvidence: null,
  duplicateGroup: null,
  searchText: "vela de aniversario",
  searchTokens: [],
  status: "pendente",
  inLatestImport: true,
};

it("mantém o nome acessível do botão de publicação durante o salvamento", () => {
  render(
    <LaunchSheet
      item={item}
      categories={[]}
      userEmail={null}
      onClose={vi.fn()}
      onChanged={vi.fn()}
    />,
  );

  const publish = screen.getByRole("button", { name: "Publicar na loja" });
  expect(publish.hasAttribute("disabled")).toBe(false);

  // Pular ativa o mesmo estado de salvamento sem exigir o formulário completo.
  fireEvent.click(screen.getByRole("button", { name: "Pular" }));

  const saving = screen.getByRole("button", { name: /Publicando…/ });
  expect(saving.hasAttribute("disabled")).toBe(true);
  expect(saving.getAttribute("aria-busy")).toBe("true");
});
