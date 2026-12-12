import { SITE_URL } from "@/lib/siteUrl";
import { STORE_ADDRESS, STORE_ADDRESS_LINE } from "@/lib/storeAddress";
import {
  DEFAULT_STORE_WHATSAPP,
  pageHelloText,
  storeWhatsAppUrl,
} from "@/lib/whatsapp";
import { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  collection,
  getDocs,
  doc,
  getDoc,
  query,
  orderBy,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { toPlain } from "@/lib/firestorePlain";
import { Category, KitRecipe, Product, StoreSection } from "@/types";
import { customerCatalog } from "@/lib/customerCatalog";
import { resolveShelves, type ShelfProducts } from "@/lib/shelves";
import { SectionRenderer } from "@/components/sections/SectionRenderer";
import { Button } from "@/components/ui/button";
import { SafeImage } from "@/components/ui/SafeImage";
import { ThirdPartyBrandNotice } from "@/components/layout/ThirdPartyBrandNotice";
import {
  Leaf,
  Sparkles,
  Heart,
  MapPin,
  Phone,
  Star,
  ArrowRight,
  Droplet,
  Flower2,
  Wind,
  Sun,
} from "lucide-react";

export const revalidate = 600;

export const metadata: Metadata = {
  title:
    "Natura em Boa Vista RR | Perfumes, Cosméticos e Maquiagem",
  description:
    `Produtos Natura na Mix Novidades, em Boa Vista - Roraima: consulte a disponibilidade atual de perfumes, cosméticos e maquiagem. Preço, estoque e condições de retirada ou entrega são confirmados no atendimento pelo WhatsApp.`,
  keywords: [
    "natura boa vista rr",
    "perfumes natura boa vista",
    "cosméticos natura roraima",
    "maquiagem natura boa vista",
    "kaiak natura",
    "ekos natura boa vista",
    "tododia natura",
    "produtos natura doutor silvio botelho",
  ],
  alternates: {
    // Relativo: o metadataBase do layout completa com o domínio certo (#400).
    canonical: "/natura",
  },
};

interface NaturaPageSettings {
  sections: StoreSection[];
}

// Com `revalidate` (sem `force-dynamic`, issue #113) a rota vira
// elegível a prerender em build time — `next build` chama este componente
// de verdade durante o build, inclusive no CI, onde as credenciais do
// Firebase são dummy (ver .github/workflows). Sem o try/catch, o
// PERMISSION_DENIED do Firestore contra credencial fake derrubava o build
// inteiro (visto em CI: "Error occurred prerendering page /natura"). Mesmo
// padrão de fallback silencioso já usado em src/app/page.tsx (home) — só
// que ali já existia desde antes de #113, aqui faltava porque a rota nunca
// tinha sido prerenderizada em build antes.
async function getNaturaData(): Promise<{
  settings: NaturaPageSettings;
  shelves: ShelfProducts;
}> {
  try {
    const [productsSnap, settingsSnap, recipesSnap, categoriesSnap] =
      await Promise.all([
        getDocs(query(collection(db, "products"), orderBy("name"))),
        getDoc(doc(db, "settings", "natura")),
        getDocs(collection(db, "kit_recipes")),
        getDocs(query(collection(db, "categories"), orderBy("order"))),
      ]);

    // toPlain: Timestamp do Firestore não pode ir para Client Component.
    const products = productsSnap.docs.map((d) =>
      toPlain({ id: d.id, ...d.data() })
    ) as Product[];
    const recipes = recipesSnap.docs.map((d) =>
      toPlain({ id: d.id, ...d.data() })
    ) as KitRecipe[];
    const categories = categoriesSnap.docs.map((d) =>
      toPlain({ id: d.id, ...d.data() })
    ) as Category[];

    const settings = settingsSnap.exists()
      ? (toPlain(settingsSnap.data()) as NaturaPageSettings)
      : { sections: [] };

    // Cada vitrine leva só os próprios produtos (#399), já no HTML.
    const catalog = customerCatalog(products, recipes).products;
    const shelves = resolveShelves(settings.sections, catalog, categories);

    return { settings, shelves };
  } catch (error) {
    // Fora do build, relança: numa revalidação com falha o Next mantém a
    // última página boa em vez de guardar uma home sem vitrine por 60 s. No
    // build não há versão anterior, então sai o fallback e o navegador
    // resolve as vitrines sozinho (revisão do #429).
    if (process.env.NEXT_PHASE !== "phase-production-build") throw error;
    console.error(
      `Erro ao buscar dados da página Natura: ${
        (error as any)?.message || "Erro desconhecido"
      }`
    );
    return { settings: { sections: [] }, shelves: {} };
  }
}

export default async function NaturaPage() {
  const { settings, shelves } = await getNaturaData();

  const activeSections = settings.sections?.filter((s) => s.isActive) || [];
  const whatsappUrl = storeWhatsAppUrl(
    DEFAULT_STORE_WHATSAPP,
    pageHelloText(`${SITE_URL}/natura`)
  );

  return (
    <main className="bg-slate-50 min-h-screen">
      {/* HERO SECTION */}
      <section className="relative py-20 bg-[#FDECEC] overflow-hidden">
        <Image
          src="https://images.unsplash.com/photo-1596462502278-27bfdc403348?q=80&w=2000&auto=format&fit=crop"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-center opacity-15"
        />
        <div className="absolute inset-0 bg-[#FDECEC]/80" />

        <div className="container mx-auto px-4 relative z-10 text-center max-w-4xl">
          <span className="inline-block px-3 py-1 rounded-full bg-white text-[#B30F1F] text-sm font-bold border border-[#E3141E]/20 mb-6 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200">
            🌿 Produtos Natura — consulte a disponibilidade
          </span>
          <h1 className="text-4xl md:text-6xl font-black text-[#6B0F1A] mb-6 leading-tight motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200">
            Natura em Boa Vista <br />
            <span className="text-[#E3141E]">
              Beleza e Bem-Estar
            </span>
          </h1>
          <p className="text-lg text-slate-600 mb-8 max-w-2xl mx-auto motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200">
            A Mix Novidades, no bairro {STORE_ADDRESS.neighborhood}, pode ter
            perfumes, cosméticos e maquiagem Natura conforme o estoque do
            momento. Disponibilidade, preço e condições de retirada ou entrega
            são confirmados no atendimento pelo WhatsApp.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200">
            <Button asChild className="h-14 px-8 text-lg font-bold rounded-full bg-[#E3141E] hover:bg-[#B30F1F] text-white shadow-xl transition-all hover:scale-105">
              <a href="#produtos">Ver Produtos Natura</a>
            </Button>
            <Button
              asChild
              variant="outline"
              className="h-14 px-8 text-lg font-bold rounded-full text-[#6B0F1A] border-[#E3141E]/20 hover:bg-white hover:text-[#6B0F1A] hover:border-[#E3141E]/30 transition-all bg-transparent"
            >
              <Link href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                <Phone className="mr-2 h-5 w-5" /> Falar no WhatsApp
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="bg-white border-b border-slate-200">
        <div className="container mx-auto px-4 py-6 max-w-4xl">
          <ThirdPartyBrandNotice />
          <p className="mt-3 text-sm text-slate-600">
            Saiba mais sobre a loja na página{" "}
            <Link href="/sobre" className="font-semibold text-[#B30F1F] underline">
              Sobre a Mix Novidades
            </Link>
            .
          </p>
        </div>
      </section>

      {/* SEO CONTENT SECTION */}
      <section className="py-16 md:py-24">
        <div className="container mx-auto px-4">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div className="space-y-6">
              <h2 className="text-3xl font-black text-slate-800">
                Como comprar Natura na Mix Novidades?
              </h2>
              <div className="space-y-4">
                <FeatureItem
                  title="Disponibilidade confirmada no atendimento"
                  desc="A vitrine desta página pode não refletir todo o estoque da loja física. Antes de fechar o pedido, confirmamos pelo WhatsApp se o item procurado está disponível."
                />
                <FeatureItem
                  title="Atendimento na loja"
                  desc="Nossa equipe pode ajudar você a comparar as opções que estiverem em estoque no momento da consulta."
                />
                <FeatureItem
                  title="Retirada ou entrega combinadas"
                  desc={`Nossa loja física fica no bairro ${STORE_ADDRESS.neighborhood}. Prazos, taxas e condições de retirada ou entrega são informados e confirmados no atendimento pelo WhatsApp.`}
                />
                <FeatureItem
                  title="Consulte o estoque atual"
                  desc="Perfumes, cosméticos, maquiagem e itens para cabelo e corpo podem entrar e sair de estoque. Consulte a disponibilidade antes de ir à loja."
                />
              </div>
            </div>

            <div className="relative h-[500px] rounded-3xl overflow-hidden shadow-2xl group border-4 border-white">
              <SafeImage
                src="/loja-fachada.webp"
                alt="Fachada da loja física Mix Novidades em Boa Vista"
                name="Fachada Mix Novidades"
                fill
                sizes="(min-width: 768px) 50vw, 100vw"
                className="object-cover transition-transform duration-700 hover:scale-105"
              />
              <div className="absolute inset-0 bg-[#6B0F1A]/60 pointer-events-none" />
              <div className="absolute bottom-6 left-6 text-white z-10">
                <p className="font-bold text-lg flex items-center gap-2">
                  <MapPin size={18} className="text-[#FDECEC]" /> Mix Novidades
                </p>
                <p className="text-sm opacity-90 pl-6">
                  {STORE_ADDRESS.street}
                  <br /> {STORE_ADDRESS.neighborhood}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* LINHAS NATURA - SEO RICH CONTENT */}
      <section className="py-16 bg-white">
        <div className="container mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-black text-slate-800 mb-4">
              Linhas Natura que você pode consultar
            </h2>
            <p className="text-slate-600 max-w-2xl mx-auto">
              Conheça algumas linhas da marca e consulte pelo WhatsApp quais
              itens estão em estoque na Mix Novidades no momento.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
            <ProductLineCard
              icon={<Wind className="w-8 h-8" />}
              name="Kaiak"
              desc="Perfumes masculinos e femininos com fragrâncias marcantes e duradouras"
              color="blue"
            />
            <ProductLineCard
              icon={<Leaf className="w-8 h-8" />}
              name="Ekos"
              desc="Cosméticos naturais com ingredientes da biodiversidade brasileira"
              color="green"
            />
            <ProductLineCard
              icon={<Droplet className="w-8 h-8" />}
              name="Tododia"
              desc="Hidratantes e sabonetes líquidos para cuidado diário da pele"
              color="purple"
            />
            <ProductLineCard
              icon={<Flower2 className="w-8 h-8" />}
              name="Chronos"
              desc="Linha anti-idade com tecnologia avançada para rejuvenescimento"
              color="pink"
            />
          </div>
        </div>
      </section>

      {/* DYNAMIC PRODUCT SECTIONS */}
      <section id="produtos" className="py-16 bg-slate-50 scroll-mt-20">
        <div className="container mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-black text-slate-800 mb-4">
              Vitrine Natura da Mix Novidades
            </h2>
            <p className="text-slate-600 max-w-2xl mx-auto">
              Os itens publicados aqui dependem do estoque atual. Se não
              encontrar o que procura, consulte a loja pelo WhatsApp.
            </p>
          </div>

          {activeSections.length > 0 ? (
            <div className="space-y-16">
              {activeSections.map((section) => (
                <SectionRenderer
                  key={section.id}
                  section={section}
                  products={shelves[section.id] ?? []}
                  preResolved
                  onScrollRequest={() => {}}
                />
              ))}
            </div>
          ) : (
            <div className="text-center py-20 bg-white rounded-2xl shadow-sm">
              <Leaf className="w-16 h-16 mx-auto mb-4 text-green-300" />
              <h3 className="text-2xl font-bold text-slate-700 mb-2">
                Nenhum produto publicado nesta vitrine no momento
              </h3>
              <p className="text-slate-500">
                Isso não significa que a loja física esteja sem itens Natura:
                consulte a disponibilidade atual pelo WhatsApp antes de fazer
                o pedido.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* SEO TEXT BLOCK - NATURA INFO */}
      <section className="py-16 bg-[#FDECEC]">
        <div className="container mx-auto px-4 max-w-4xl">
          <article className="prose prose-lg max-w-none">
            <h2 className="text-3xl font-black text-slate-800 mb-6 flex items-center gap-3">
              <Leaf className="text-green-600" size={32} />
              Natura em Boa Vista: Beleza Sustentável e Brasileira
            </h2>

            <p className="text-slate-700 leading-relaxed mb-4">
              A <strong>Natura</strong> é uma das marcas de cosméticos mais
              amadas do Brasil, conhecida por sua filosofia de{" "}
              <strong>beleza sustentável</strong> e produtos de alta qualidade.
              Na <strong>Mix Novidades em Boa Vista - RR</strong>, no bairro{" "}
              <strong>{STORE_ADDRESS.neighborhood}</strong>, a disponibilidade
              de itens Natura varia conforme o estoque. Consulte pelo WhatsApp
              o produto procurado, o preço atual e as condições de retirada
              ou entrega antes de fechar o pedido.
            </p>

            <h3 className="text-2xl font-bold text-slate-800 mt-8 mb-4">
              Perfumes Natura: Fragrâncias Inesquecíveis
            </h3>
            <p className="text-slate-700 leading-relaxed mb-4">
              Os <strong>perfumes Natura</strong> são referência em qualidade e
              durabilidade. Linhas como <strong>Kaiak</strong>,{" "}
              <strong>Luna</strong>, <strong>Homem</strong> e{" "}
              <strong>Essencial</strong> oferecem opções para todos os gostos,
              desde fragrâncias amadeiradas até florais delicados. Cada perfume
              Natura conta uma história e marca presença.
            </p>

            <h3 className="text-2xl font-bold text-slate-800 mt-8 mb-4">
              Cosméticos e Cuidados com a Pele
            </h3>
            <p className="text-slate-700 leading-relaxed mb-4">
              A linha <strong>Ekos</strong> traz o melhor da{" "}
              <strong>biodiversidade brasileira</strong> em produtos para cabelo
              e corpo. <strong>Tododia</strong> oferece hidratação intensa com
              fragrâncias incríveis. Já <strong>Chronos</strong> é a escolha
              perfeita para quem busca tratamento anti-idade com tecnologia de
              ponta.
            </p>

            <h3 className="text-2xl font-bold text-slate-800 mt-8 mb-4">
              Maquiagem Natura: Beleza com Propósito
            </h3>
            <p className="text-slate-700 leading-relaxed">
              A linha <strong>Una</strong> de maquiagem Natura oferece produtos
              veganos e de alta performance. Batons, bases, sombras e muito mais
              para realçar sua beleza natural com qualidade profissional.
            </p>
          </article>
        </div>
      </section>

      {/* FAQ SECTION */}
      <section className="py-16 bg-white border-y border-slate-100">
        <div className="container mx-auto px-4 max-w-4xl">
          <h2 className="text-3xl font-black text-center text-slate-800 mb-12">
            Perguntas Frequentes sobre Natura
          </h2>

          <div className="grid gap-6">
            <FaqItem
              q="Onde comprar produtos Natura em Boa Vista?"
              a={`Na Mix Novidades, no bairro ${STORE_ADDRESS.neighborhood}, você pode consultar quais produtos Natura estão em estoque no momento. A disponibilidade varia e é confirmada no atendimento pelo WhatsApp.`}
            />
            <FaqItem
              q="Como confirmo informações sobre um produto Natura?"
              a="Consulte a loja pelo WhatsApp informando o item procurado. Disponibilidade, preço e demais informações do produto são confirmados no atendimento antes da compra."
            />
            <FaqItem
              q="Posso fazer pedidos online e retirar na loja?"
              a="Você pode montar seu pedido pelo site e concluir pelo WhatsApp. Retirada na loja ou entrega, quando disponível, têm prazos e condições confirmados no atendimento."
            />
            <FaqItem
              q="Quais linhas Natura vocês têm disponíveis?"
              a="A disponibilidade de linhas como Kaiak, Ekos, Tododia e Chronos varia conforme o estoque. Consulte pelo WhatsApp quais itens estão disponíveis no momento."
            />
            <FaqItem
              q="Natura tem produtos veganos?"
              a="A Natura possui linhas com propostas veganas. Como a disponibilidade na loja varia, consulte nossa equipe sobre os itens em estoque e as informações de cada produto."
            />
          </div>
        </div>
      </section>

      {/* MAPA / LOCALIZAÇÃO */}
      <section className="py-20 bg-slate-50">
        <div className="container mx-auto px-4 text-center">
          <h2 className="text-3xl font-black text-slate-800 mb-2">
            Venha nos visitar
          </h2>
          <p className="text-slate-500 mb-8">
            {STORE_ADDRESS_LINE}
          </p>

          <div className="max-w-5xl mx-auto h-96 rounded-3xl overflow-hidden shadow-xl border border-slate-200 bg-slate-200 relative">
            <iframe
              title="Mapa: localização da Mix Novidades em Boa Vista"
              src="https://maps.google.com/maps?q=Mix%20Novidades%20Boa%20Vista&t=&z=15&ie=UTF8&iwloc=&output=embed"
              width="100%"
              height="100%"
              style={{ border: 0 }}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              className="grayscale hover:grayscale-0 transition-all duration-700 block"
            ></iframe>
          </div>
        </div>
      </section>

      {/* FOOTER CTA */}
      <section className="py-16 bg-[#FDECEC] text-[#6B0F1A] text-center">
        <div className="container mx-auto px-4">
          <h2 className="text-3xl md:text-4xl font-black mb-6">
            Consulte a disponibilidade atual
          </h2>
          <Button asChild className="h-16 px-10 text-xl font-bold bg-[#E3141E] text-white hover:bg-[#B30F1F] rounded-full shadow-lg hover:scale-105 transition-all">
            <a href="#produtos">
              Ver a vitrine <ArrowRight className="ml-2" />
            </a>
          </Button>
        </div>
      </section>
    </main>
  );
}

function FeatureItem({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="flex gap-4 p-4 rounded-xl hover:bg-white hover:shadow-md transition-all border border-transparent hover:border-slate-100">
      <div className="bg-[#FDECEC] p-3 rounded-lg h-fit text-[#E3141E]">
        <Star className="fill-[#E3141E]" size={20} />
      </div>
      <div>
        <h3 className="font-bold text-slate-800 mb-1">{title}</h3>
        <p className="text-slate-600 text-sm leading-relaxed">{desc}</p>
      </div>
    </div>
  );
}

function ProductLineCard({
  icon,
  name,
  desc,
  color,
}: {
  icon: React.ReactNode;
  name: string;
  desc: string;
  color: "blue" | "green" | "purple" | "pink";
}) {
  const colorClasses = {
    blue: "bg-blue-50 text-blue-600 border-blue-200 hover:border-blue-400",
    green: "bg-green-50 text-green-600 border-green-200 hover:border-green-400",
    purple:
      "bg-purple-50 text-purple-600 border-purple-200 hover:border-purple-400",
    pink: "bg-pink-50 text-pink-600 border-pink-200 hover:border-pink-400",
  };

  return (
    <div
      className={`p-6 rounded-2xl border-2 transition-all hover:shadow-lg hover:scale-105 ${colorClasses[color]}`}
    >
      <div className="mb-4">{icon}</div>
      <h3 className="text-xl font-black mb-2">{name}</h3>
      <p className="text-sm text-slate-600 leading-relaxed">{desc}</p>
    </div>
  );
}

function FaqItem({ q, a }: { q: string; a: string }) {
  return (
    <div className="bg-slate-50 border border-slate-200 p-6 rounded-2xl hover:border-[#E3141E]/20 transition-colors">
      <h3 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
        <span className="text-[#B30F1F]">?</span> {q}
      </h3>
      <p className="text-slate-600 pl-5">{a}</p>
    </div>
  );
}
