// Capa social oficial da Mix (identidade vermelha), compartilhada pelas
// rotas opengraph-image e twitter-image para as duas nunca divergirem (#597).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const storefrontShareImageAlt =
  "Mix Novidades: presentes, embalagens e utilidades em Boa Vista, RR";

export const storefrontShareImageSize = {
  width: 1200,
  height: 630,
};

export const storefrontShareImageContentType = "image/png";

export async function loadStorefrontShareImageFonts() {
  const [semiBold, bold, extraBold, black] = await Promise.all([
    readFile(join(process.cwd(), "src/lib/fonts/Poppins-SemiBold.ttf")),
    readFile(join(process.cwd(), "src/lib/fonts/Poppins-Bold.ttf")),
    readFile(join(process.cwd(), "src/lib/fonts/Poppins-ExtraBold.ttf")),
    readFile(join(process.cwd(), "src/lib/fonts/Poppins-Black.ttf")),
  ]);

  const fonts = [
    { name: "Poppins", data: semiBold, weight: 600 as const, style: "normal" as const },
    { name: "Poppins", data: bold, weight: 700 as const, style: "normal" as const },
    { name: "Poppins", data: extraBold, weight: 800 as const, style: "normal" as const },
    { name: "Poppins", data: black, weight: 900 as const, style: "normal" as const },
  ];

  for (const font of fonts) {
    if (font.data.byteLength === 0) {
      throw new Error(`Fonte OG vazia: ${font.name} ${font.weight}`);
    }
  }

  return fonts;
}

export async function renderStorefrontShareImage() {
  const fonts = await loadStorefrontShareImageFonts();

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#E3141E",
          padding: "24px",
          fontFamily: "Poppins",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#FDECEC",
            borderRadius: "28px",
            border: "4px solid #B30F1F",
            padding: "40px 64px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              maxWidth: "520px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: 152,
                fontWeight: 900,
                lineHeight: 0.9,
                letterSpacing: -6,
                color: "#E3141E",
              }}
            >
              mix
            </div>

            <div
              style={{
                display: "flex",
                marginTop: 10,
                paddingLeft: 9,
                fontSize: 34,
                fontWeight: 800,
                letterSpacing: 9,
                color: "#B30F1F",
              }}
            >
              NOVIDADES
            </div>

            <div
              style={{
                display: "flex",
                width: 72,
                height: 5,
                borderRadius: 999,
                backgroundColor: "#E3141E",
                marginTop: 28,
                marginBottom: 24,
              }}
            />

            <div
              style={{
                display: "flex",
                justifyContent: "center",
                fontSize: 28,
                fontWeight: 600,
                lineHeight: 1.35,
                color: "#6B0F1A",
                textAlign: "center",
              }}
            >
              Presentes, embalagens e utilidades em Boa Vista, RR
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginTop: 30,
                padding: "10px 28px",
                borderRadius: 999,
                backgroundColor: "#6B0F1A",
                color: "#FDECEC",
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: 1,
              }}
            >
              mixnovidades.com
            </div>
          </div>
        </div>
      </div>
    ),
    {
      ...storefrontShareImageSize,
      fonts,
    }
  );
}
