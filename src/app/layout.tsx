import type { Metadata } from "next";
import { Inter, Poppins } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/providers/ThemeProvider";
import { SkipLink } from "@/components/layout/SkipLink";
import Navbar from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import ConditionalFooter from "@/components/layout/ConditionalFooter";
import { FloatingWhatsApp } from "@/components/layout/FloatingWhatsApp";
import { TransitionBanner } from "@/components/layout/TransitionBanner";
import { Toaster } from "@/components/ui/sonner";
import { CartSidebar } from "@/components/features/CartSidebar";
// 1. IMPORT DO MODAL (lazy via wrapper client — ver KitBuilderModalLoader.tsx.
// `next/dynamic({ ssr: false })` não é permitido direto num Server Component
// como este layout, por isso o dynamic() mora num Client Component dedicado.
import { KitBuilderModalLoader } from "@/components/features/KitBuilderModalLoader";
import OrganizationJsonLd from "@/components/seo/OrganizationJsonLd";
import { SITE_URL } from "@/lib/siteUrl";
import { PrivacyTelemetry } from "@/components/layout/PrivacyTelemetry";

const inter = Inter({ subsets: ["latin"] });
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "600"],
  display: "swap",
  variable: "--mix-font-store",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Mix Novidades | Presentes e Festas em Boa Vista",
    template: "%s | Mix Novidades",
  },
  description:
    "Mix Novidades em Boa Vista - RR: fitas, balões, presentes e utilidades. Monte seu pedido pelo site e confirme disponibilidade, preço e condições de retirada ou entrega pelo WhatsApp.",
  keywords: [
    "Mix Novidades",
    "Fitas",
    "Balões",
    "Presentes",
    "Natura",
    "Boa Vista",
    "Roraima",
    "Decoração de Festas",
    "Laços Personalizados",
  ],
  authors: [{ name: "Mix Novidades" }],
  creator: "Mix Novidades",
  publisher: "Mix Novidades",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "/",
    title: "Mix Novidades | Presentes e Festas",
    description:
      "A melhor seleção de fitas, balões e presentes de Boa Vista. Personalize seu pedido online!",
    siteName: "Mix Novidades",
    // Imagem da capa: src/app/opengraph-image.tsx.
  },
  twitter: {
    card: "summary_large_image",
    title: "Mix Novidades | Presentes e Festas",
    description: "Encomende fitas, balões e presentes online em Boa Vista.",
    creator: "@lojamixnovidades",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: "google-site-verification-code", // Placeholder
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={poppins.variable}>
      {/* suppressHydrationWarning={true}
        Impede que extensões do navegador (como ColorZilla/Grammarly) quebram o app 
        ao injetar atributos no body antes do React carregar.
      */}
      <body className={inter.className} suppressHydrationWarning={true}>
        <SkipLink />
        <ThemeProvider>
          <Navbar />
          <TransitionBanner />
          <FloatingWhatsApp />

          {/* 2. MODAL DISPONÍVEL GLOBALMENTE (lazy, ver KitBuilderModalLoader.tsx) */}
          <KitBuilderModalLoader />

          <div id="conteudo" tabIndex={-1} className="min-h-screen">
            {children}
          </div>

          <ConditionalFooter />
          <CartSidebar />
          <Toaster
            richColors
            position="top-center"
            duration={2000}
            closeButton
            expand={false}
            visibleToasts={3}
          />
          <OrganizationJsonLd />
        </ThemeProvider>
        {/* Analytics + SpeedInsights com scrub do ID do pedido (#636) */}
        <PrivacyTelemetry />
      </body>
    </html>
  );
}
