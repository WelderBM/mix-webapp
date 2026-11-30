import { describe, expect, it } from "vitest";
import { DEFAULT_TRANSITION_TEXT, transitionBannerText } from "./transitionBanner";

// 30/11/2026 23:30 em Boa Vista = 01/12 03:30 UTC.
const late30 = Date.UTC(2026, 11, 1, 3, 30);

describe("transitionBannerText (#476)", () => {
  it("desligada ou sem configuração: não aparece", () => {
    expect(transitionBannerText(undefined, late30)).toBeNull();
    expect(transitionBannerText({ enabled: false }, late30)).toBeNull();
  });

  it("ligada sem texto: usa o texto padrão", () => {
    expect(transitionBannerText({ enabled: true }, late30)).toBe(DEFAULT_TRANSITION_TEXT);
    expect(transitionBannerText({ enabled: true, text: "   " }, late30)).toBe(DEFAULT_TRANSITION_TEXT);
  });

  it("texto do admin vale", () => {
    expect(transitionBannerText({ enabled: true, text: "Estamos atualizando." }, late30)).toBe("Estamos atualizando.");
  });

  it("a data de fim é o último dia, contado em Boa Vista", () => {
    // Ainda é 30/11 em Boa Vista (já é 01/12 em UTC): aparece.
    expect(transitionBannerText({ enabled: true, until: "2026-11-30" }, late30)).not.toBeNull();
    // Passou do dia: some sozinha.
    expect(transitionBannerText({ enabled: true, until: "2026-11-29" }, late30)).toBeNull();
  });

  it("data inválida é ignorada", () => {
    expect(transitionBannerText({ enabled: true, until: "30/11" }, late30)).not.toBeNull();
  });
});
