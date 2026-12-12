import { postalAddressJsonLd } from "@/lib/storeAddress";
import { SITE_URL } from "@/lib/siteUrl";
import { openingHoursSpecification } from "@/lib/storeHours";

export default function OrganizationJsonLd() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: "Mix Novidades",
    // Domínio real (era mixnovidades.com.br, que não existe, e logo.png dava 404 — #400).
    image: `${SITE_URL}/icon.png`,
    "@id": SITE_URL,
    url: SITE_URL,
    telephone: "+5595984244194",
    address: postalAddressJsonLd(),
    geo: {
      "@type": "GeoCoordinates",
      // Aproximadas: o dono manda o link do Maps com o pino exato (#448).
      latitude: 2.818,
      longitude: -60.671,
    },
    openingHoursSpecification: openingHoursSpecification(),
    // Formas de pagamento e área atendida (vistoria de SEO, 27/11).
    priceRange: "$",
    currenciesAccepted: "BRL",
    paymentAccepted: "Pix, Dinheiro, Cartão de crédito, Cartão de débito",
    areaServed: { "@type": "City", name: "Boa Vista" },
    sameAs: ["https://instagram.com/lojamixnovidades"],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  );
}
