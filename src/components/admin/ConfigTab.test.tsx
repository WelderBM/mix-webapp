// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { StoreSettings } from "@/types";
import { ConfigTab } from "./ConfigTab";

const settings: StoreSettings = {
  id: "store",
  storeName: "Mix Novidades",
  whatsappNumber: "5595999999999",
  whatsappGroupLink: "https://chat.whatsapp.com/exemplo",
  theme: { primaryColor: "#ff0000", activeTheme: "default" },
  filters: { activeCategories: [], categoryOrder: [] },
  homeSections: [],
};

describe("ConfigTab", () => {
  it("associa os rótulos aos campos da loja e identifica o botão de teste", () => {
    render(<ConfigTab settings={settings} setSettings={vi.fn()} />);

    expect(screen.getByLabelText<HTMLInputElement>("Nome da Loja").value).toBe(settings.storeName);
    expect(screen.getByLabelText<HTMLInputElement>("Número do WhatsApp (Admin)").value).toBe(
      settings.whatsappNumber,
    );
    expect(screen.getByLabelText<HTMLInputElement>("Link do Grupo WhatsApp (Pós-Venda)").value).toBe(
      settings.whatsappGroupLink,
    );
    expect(screen.getByRole("button", { name: /testar link do grupo/i }).textContent).toBe("Testar");
  });
});
