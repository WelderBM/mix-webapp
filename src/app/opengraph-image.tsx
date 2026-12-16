import {
  renderStorefrontShareImage,
  storefrontShareImageAlt,
  storefrontShareImageContentType,
  storefrontShareImageSize,
} from "@/lib/storefrontShareImageRenderer";

export const alt = storefrontShareImageAlt;

export const size = storefrontShareImageSize;

export const contentType = storefrontShareImageContentType;

export default async function Image() {
  return renderStorefrontShareImage();
}
