import { describe, expect, it } from "vitest";
import { readRibbonUsagePhotos, selectRibbonUsagePhotos, type RibbonUsagePhoto } from "./ribbonUsagePhotos";

const photo = (id: string, finish = "Lisa", colors: string[] = []): RibbonUsagePhoto => ({
  id, url: `https://firebasestorage.googleapis.com/v0/b/dummy/o/${id}`, description: `Laço ${id}`, finish, colors,
});

describe("fotos de uso das fitas (#456)", () => {
  it("ignora registros inválidos e identificadores repetidos", () => {
    const good = photo("a");
    expect(readRibbonUsagePhotos([good, good, null, { ...photo("b"), colors: [null] }, {
      ...photo("c"), url: "https://site-invalido.example/foto.webp",
    }])).toEqual([good]);
  });

  it("prioriza acabamento e cor na página da fita e filtra por acabamento em /fitas", () => {
    const photos = [photo("a", "Decorada"), photo("b", "Lisa", ["Lilás"]), photo("c", "Decorada", ["Lilás"])];
    const criteria = { day: "2026-11-30", page: "fita", finish: "Decorada", productName: "Fita lilás 32 mm" };
    expect(selectRibbonUsagePhotos(photos, criteria)[0].id).toBe("c");
    expect(selectRibbonUsagePhotos(photos, { ...criteria, filterByFinish: true }).map((p) => p.id)).toEqual(["c", "a"]);
  });

  it("mantém a ordem no mesmo dia e página, varia a amostra e limita a oito fotos", () => {
    const photos = Array.from({ length: 16 }, (_, i) => photo(`foto-${i}`));
    const criteria = { day: "2026-11-30", page: "home" };
    const selected = selectRibbonUsagePhotos(photos, criteria);
    expect(selected).toHaveLength(8);
    expect(selectRibbonUsagePhotos(photos, criteria)).toEqual(selected);
    expect(selectRibbonUsagePhotos(photos, { ...criteria, page: "fitas" })).not.toEqual(selected);
    expect(selectRibbonUsagePhotos(photos, { ...criteria, day: "2026-12-01" })).not.toEqual(selected);
  });
});
