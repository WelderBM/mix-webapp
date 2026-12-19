// Endereço da loja física — fonte única (#448). Header, rodapé, /natura,
// /baloes-boa-vista, meu-pedido, admin e dados estruturados leem daqui. Para
// a busca local do Google, endereço precisa ser idêntico em todo lugar.
//
// Dono, 27/11/2026: CEP 69314-543, bairro Doutor Sílvio Botelho (faixa
// oficial do CEP: 69314-452 a 69314-568). O "Sen. Hélio Campos" que o Google
// Maps mostra é rótulo de área do Maps; não vai para o site.

export const STORE_ADDRESS = {
  street: "Rua Pedro Aldemar Bantim, 945",
  neighborhood: "Doutor Sílvio Botelho",
  city: "Boa Vista",
  region: "RR",
  postalCode: "69314-543",
  country: "BR",
} as const;

// "Boa Vista - RR"
export const STORE_CITY_LINE = `${STORE_ADDRESS.city} - ${STORE_ADDRESS.region}`;

// "Rua Pedro Aldemar Bantim, 945 - Doutor Sílvio Botelho - Boa Vista - RR"
export const STORE_ADDRESS_LINE = `${STORE_ADDRESS.street} - ${STORE_ADDRESS.neighborhood} - ${STORE_CITY_LINE}`;

export const STORE_MAPS_URL = `https://maps.google.com/?q=${encodeURIComponent(
  `${STORE_ADDRESS.street}, ${STORE_ADDRESS.neighborhood}, ${STORE_ADDRESS.city} - ${STORE_ADDRESS.region}, ${STORE_ADDRESS.postalCode}`
)}`;

export const STORE_MAPS_EMBED_QUERY = `Mix Novidades ${STORE_ADDRESS.city}`;

export function storeMapsEmbedUrl(zoom = 15): string {
  const safeZoom =
    typeof zoom === "number" && Number.isFinite(zoom)
      ? Math.min(21, Math.max(1, Math.round(zoom)))
      : 15;
  return `https://maps.google.com/maps?q=${encodeURIComponent(
    STORE_MAPS_EMBED_QUERY
  )}&t=&z=${safeZoom}&ie=UTF8&iwloc=&output=embed`;
}

export function postalAddressJsonLd() {
  return {
    "@type": "PostalAddress",
    streetAddress: STORE_ADDRESS.street,
    addressLocality: STORE_ADDRESS.city,
    addressRegion: STORE_ADDRESS.region,
    postalCode: STORE_ADDRESS.postalCode,
    addressCountry: STORE_ADDRESS.country,
  };
}
