import { SITE_URL } from "@/lib/siteUrl";
import {
  STORE_ADDRESS,
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
} from "@/lib/storeAddress";
import { pageHelloText, storeWhatsAppUrl } from "@/lib/whatsapp";
import { getStoreWhatsAppNumber } from "@/lib/storeWhatsAppServer";
import { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { MapPin, Phone, CheckCircle, Star, ArrowRight } from "lucide-react";
import { SafeImage } from "@/components/ui/SafeImage";
import { StoreMapEmbed } from "@/components/layout/StoreMapEmbed";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Balões em Boa Vista RR | Decoração de Festas",
  description:
    "Procurando balões em Boa Vista - Roraima? Na Mix Novidades você consulta opções de cores e modelos como São Roque e metalizados conforme o estoque, com disponibilidade e preço confirmados no WhatsApp.",
  keywords: [
    "balões boa vista rr",
    "artigos de festa boa vista",
    "balões são roque boa vista",
    "decoração de festa roraima",
    "loja de balões doutor silvio botelho",
  ],
  alternates: {
    // Relativo: o metadataBase do layout completa com o domínio certo (#400).
    canonical: "/baloes-boa-vista",
  },
};

export default async function BaloesBoaVistaPage() {
  const whatsappNumber = await getStoreWhatsAppNumber();
  const whatsappUrl = storeWhatsAppUrl(
    whatsappNumber,
    pageHelloText(`${SITE_URL}/baloes-boa-vista`)
  );

  return (
    <main className="bg-slate-50 min-h-screen">
      {/* HERO SECTION */}
      <section className="relative py-20 bg-brand-soft border-b border-brand/10 overflow-hidden">
        <div className="container mx-auto px-4 relative z-10 text-center max-w-4xl">
          <span className="inline-block px-3 py-1 rounded-full bg-white text-[#B30F1F] text-sm font-bold border border-[#E3141E]/20 mb-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
            🎈 Sua festa começa aqui
          </span>
          <h1 className="text-4xl md:text-6xl font-black text-[#6B0F1A] mb-6 leading-tight animate-in fade-in slide-in-from-bottom-6 duration-700 delay-100">
            Opções de <br />
            <span className="text-[#E3141E]">
              Balões em Boa Vista
            </span>
          </h1>
          <p className="text-lg text-slate-600 mb-8 max-w-2xl mx-auto animate-in fade-in slide-in-from-bottom-6 duration-700 delay-200">
            Na Mix Novidades, no bairro {STORE_ADDRESS.neighborhood}, você pode
            consultar balões São Roque, metalizados e candy colors conforme o
            estoque do momento. Monte sua solicitação online e confirme
            disponibilidade, preço e retirada pelo WhatsApp.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 animate-in fade-in slide-in-from-bottom-6 duration-700 delay-300">
            <Link href="/baloes">
              <Button className="h-14 px-8 text-lg font-bold rounded-full bg-[#E3141E] hover:bg-[#B30F1F] text-white shadow-xl transition-all hover:scale-105">
                Fazer Orçamento Online
              </Button>
            </Link>
            <Link href={whatsappUrl} target="_blank" rel="noopener noreferrer">
              <Button
                variant="outline"
                className="h-14 px-8 text-lg font-bold rounded-full text-[#6B0F1A] border-[#E3141E]/20 hover:bg-white hover:text-[#6B0F1A] hover:border-[#E3141E]/30 transition-all bg-transparent"
              >
                <Phone className="mr-2 h-5 w-5" /> Falar no WhatsApp
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* SEO CONTENT SECTION */}
      <section className="py-16 md:py-24">
        <div className="container mx-auto px-4">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div className="space-y-6">
              <h2 className="text-3xl font-black text-slate-800">
                Por que escolher a Mix Novidades?
              </h2>
              <div className="space-y-4">
                <FeatureItem
                  title="Opções de balões conforme estoque"
                  desc="Trabalhamos com opções como lisos, cintilantes, metálicos e candy colors, conforme as cores e tamanhos em estoque no momento."
                />
                <FeatureItem
                  title="Solicitação de orçamento online"
                  desc="Escolha referências de cores e tamanhos pelo site para agilizar a consulta com nossa equipe no WhatsApp."
                />
                <FeatureItem
                  title="Localização Acessível"
                  desc={`Nossa loja física fica no bairro ${STORE_ADDRESS.neighborhood}, em Boa Vista.`}
                />
                <FeatureItem
                  title="Preço confirmado no orçamento"
                  desc="Monte seu orçamento pelo site e confirme disponibilidade e preço final no atendimento pelo WhatsApp."
                />
              </div>
            </div>

            <div className="relative h-[500px] rounded-3xl overflow-hidden shadow-2xl group border-4 border-white">
              <SafeImage
                src="/loja-fachada.webp"
                alt={`Loja Mix Novidades em Boa Vista - ${STORE_ADDRESS.neighborhood}`}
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

      {/* FAQ / LOCAL INFO SECTION */}
      <section className="py-16 bg-white border-y border-slate-100">
        <div className="container mx-auto px-4 max-w-4xl">
          <h2 className="text-3xl font-black text-center text-slate-800 mb-12">
            Perguntas Frequentes
          </h2>

          <div className="grid gap-6">
            <FaqItem
              q="Onde encontrar balões em Boa Vista?"
              a={`A Mix Novidades fica no bairro ${STORE_ADDRESS.neighborhood}. Você pode consultar as opções de balões, incluindo linhas como São Roque, e confirmar disponibilidade e preços atualizados pelo WhatsApp.`}
            />
            <FaqItem
              q="Quais marcas de balão vocês trabalham?"
              a="Trabalhamos com balões de marcas como São Roque e Pic Pic, conforme o estoque. Consulte pelo WhatsApp as cores e tamanhos disponíveis para a sua festa."
            />
            <FaqItem
              q="Posso montar o orçamento pelo site e retirar na loja?"
              a="Você pode indicar cores e quantidades desejadas na página de balões e enviar a solicitação pelo WhatsApp. Nossa equipe confirma a disponibilidade em estoque, o valor final e as condições de retirada na loja."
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

          <StoreMapEmbed
            zoom={15}
            className="max-w-5xl mx-auto h-96 rounded-3xl shadow-xl border border-slate-200"
            iframeClassName="grayscale hover:grayscale-0 transition-all duration-700"
          />

          <div className="mt-6 flex justify-center">
            <a
              href={STORE_MAPS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#B30F1F] hover:bg-[#E3141E] text-white px-5 py-2.5 text-sm font-semibold transition-colors shadow-sm"
            >
              <MapPin size={16} className="shrink-0" />
              Como chegar
            </a>
          </div>
        </div>
      </section>

      {/* FOOTER CTA */}
      <section className="py-16 bg-[#FDECEC] text-[#6B0F1A] text-center">
        <div className="container mx-auto px-4">
          <h2 className="text-3xl md:text-4xl font-black mb-6">
            Pronto para começar sua festa?
          </h2>
          <Link href="/baloes">
            <Button className="h-16 px-10 text-xl font-bold bg-[#E3141E] text-white hover:bg-[#B30F1F] rounded-full shadow-lg hover:scale-105 transition-all">
              Ver Catálogo de Balões <ArrowRight className="ml-2" />
            </Button>
          </Link>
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
