import { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    // Informa ao navegador o idioma dos textos exibidos na instalação.
    lang: "pt-BR",
    name: "Mix Novidades WebApp",
    short_name: "Mix Novidades",
    description:
      "Sua loja de presentes, fitas, balões e utilidades em Boa Vista.",
    start_url: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#E3141E",
    icons: [
      {
        src: "/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icon-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
