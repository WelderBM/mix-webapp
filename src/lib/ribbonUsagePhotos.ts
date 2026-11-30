import { normalizeText } from "@/lib/intake/search";

export const RIBBON_USAGE_PHOTOS_DOC = "ribbonUsagePhotos";
export const MAX_USAGE_PHOTOS = 100;

export interface RibbonUsagePhoto {
  id: string;
  url: string;
  description: string;
  finish: string;
  colors: string[];
}

export function readRibbonUsagePhotos(value: unknown): RibbonUsagePhoto[] {
  if (!Array.isArray(value)) return [];
  const photos: RibbonUsagePhoto[] = [];
  const seen = new Set<string>();
  for (const photo of value.slice(0, MAX_USAGE_PHOTOS)) {
    if (
      typeof photo?.id !== "string" || seen.has(photo.id) ||
      typeof photo.url !== "string" || !photo.url.startsWith("https://firebasestorage.googleapis.com/") ||
      typeof photo.description !== "string" || !photo.description.trim() ||
      typeof photo.finish !== "string" || !Array.isArray(photo.colors) ||
      !photo.colors.every((color: unknown) => typeof color === "string" && color.trim())
    ) continue;
    seen.add(photo.id);
    photos.push({ id: photo.id, url: photo.url, description: photo.description, finish: photo.finish, colors: photo.colors });
  }
  return photos;
}

function scoreKey(value: string) {
  let valueHash = 2166136261;
  for (const char of value) valueHash = Math.imul(valueHash ^ char.charCodeAt(0), 16777619);
  return valueHash >>> 0;
}

export function selectRibbonUsagePhotos(
  photos: RibbonUsagePhoto[],
  { day, page, finish, productName, filterByFinish }: {
    day: string;
    page: string;
    finish?: string;
    productName?: string;
    filterByFinish?: boolean;
  },
): RibbonUsagePhoto[] {
  const wantedFinish = normalizeText(finish ?? "");
  const name = ` ${normalizeText(productName ?? "").replace(/[^a-z0-9]+/g, " ")} `;
  const relevance = (photo: RibbonUsagePhoto) =>
    Number(wantedFinish !== "" && normalizeText(photo.finish) === wantedFinish) +
    Number(photo.colors.some((color) =>
      name.includes(` ${normalizeText(color).replace(/[^a-z0-9]+/g, " ").trim()} `),
    ));

  const daySeed = day + ":" + page;
  return photos
    .filter((photo) => !filterByFinish || !wantedFinish || normalizeText(photo.finish) === wantedFinish)
    .map((photo) => ({ photo, relevance: relevance(photo), order: scoreKey(photo.id + ":" + daySeed) }))
    .sort((a, b) => b.relevance - a.relevance || a.order - b.order)
    .slice(0, 8)
    .map(({ photo }) => photo);
}
