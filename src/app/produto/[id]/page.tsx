import { cache } from "react";
import { storefrontShareImage } from "@/lib/storefrontShareImage";
import { Metadata } from "next";
import { notFound } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { toPlain } from "@/lib/firestorePlain";
import { Product } from "@/types";
import { getEffectiveUnitPrice } from "@/lib/ribbon-pricing";
import ProductPageClient from "@/components/features/ProductPageClient";
import { jsonLdString, productJsonLd } from "@/lib/productJsonLd";

// ISR de 5 min (#458, decisão do dono de 28/11: até 5 min de atraso em
// preço e estoque aqui). Antes era `force-dynamic`, uma função por visita.
// O checkout confere o estoque de novo no carrinho (`ensureProducts`), então
// a compra nunca fecha com dado velho. `generateStaticParams` vazio: nada é
// gerado no build; cada produto é montado na primeira visita e guardado.
export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

interface ProductPageProps {
  params: Promise<{ id: string }>;
}

// `cache()` do React deduplica a mesma busca dentro de um único request —
// `generateMetadata` e o Server Component da página rodam em paralelo e os
// dois precisam do mesmo produto; sem isso seria um getDoc duplicado por
// carregamento de página.
const getProduct = cache(async (id: string): Promise<Product | null> => {
  try {
    const docRef = doc(db, "products", id);
    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) return null;
    // toPlain: Timestamp do Firestore não pode ir para o ProductPageClient.
    return toPlain({ id: docSnap.id, ...docSnap.data() }) as Product;
  } catch (error) {
    console.error(
      `Erro ao carregar produto ${id}: ${
        (error as any)?.message || "Erro desconhecido"
      }`
    );
    // Com ISR, devolver null aqui guardaria um 404 por 5 min numa falha
    // passageira (lição do #412). Relançando, a revalidação falha e o Next
    // continua servindo a última versão boa da página.
    throw error;
  }
});

// Idade do estoque para o texto honesto da página (#460). A data da última
// importação do Noturno fica em `settings/stockMeta` (leitura pública) e o
// prazo em `settings/general.stockFreshDays`. Falha aqui não derruba a
// página: sem data, a página só oferece confirmar no WhatsApp.
const getStockInfo = cache(
  async (): Promise<{ checkedAt: string | null; freshDays?: number }> => {
    try {
      const [meta, general] = await Promise.all([
        getDoc(doc(db, "settings", "stockMeta")),
        getDoc(doc(db, "settings", "general")),
      ]);
      const raw = meta.exists() ? meta.data().checkedAt : null;
      const ms =
        raw && typeof raw.toMillis === "function" ? raw.toMillis() : NaN;
      const days = general.exists() ? general.data().stockFreshDays : undefined;
      return {
        checkedAt: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
        freshDays: typeof days === "number" ? days : undefined,
      };
    } catch {
      return { checkedAt: null };
    }
  }
);

function resolveOgImage(product: Product): string | undefined {
  const cover = product.images?.find((img) => img.isCover);
  return cover?.url || product.images?.[0]?.url || product.imageUrl || undefined;
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { id } = await params;
  const product = await getProduct(id);

  if (!product) {
    return {
      title: "Produto não encontrado",
      description: "Este produto não está mais disponível na Mix Novidades.",
    };
  }

  const price = getEffectiveUnitPrice(product);
  const description =
    product.description ||
    `Confira ${product.name}${
      price != null ? ` por R$ ${price.toFixed(2)}` : ""
    } na Mix Novidades — presentes e festas em Boa Vista.`;
  const image = resolveOgImage(product);

  return {
    title: product.name,
    description,
    // O metadataBase do layout completa a URL sem os parâmetros de consulta (#1019).
    alternates: { canonical: `/produto/${id}` },
    // Desativado some da loja e do sitemap; o link direto ainda abre, mas o
    // Google não indexa (#400).
    ...(product.disabled === true ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title: `${product.name} | Mix Novidades`,
      description,
      images: image ? [image] : [storefrontShareImage],
    },
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { id } = await params;
  const [product, stock] = await Promise.all([getProduct(id), getStockInfo()]);

  if (!product) {
    notFound();
  }

  return (
    <>
      <script
        type="application/ld+json"
        // Preço e disponibilidade no resultado do Google (SEO).
        dangerouslySetInnerHTML={{
          __html: jsonLdString(productJsonLd(product, resolveOgImage(product))),
        }}
      />
      <ProductPageClient
        product={product}
        stockCheckedAt={stock.checkedAt}
        stockFreshDays={stock.freshDays}
      />
    </>
  );
}
