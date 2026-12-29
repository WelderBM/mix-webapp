import type { Metadata } from "next";
import Link from "next/link";
import { Clock, MapPin, MessageCircle, Phone } from "lucide-react";
import { SITE_URL } from "@/lib/siteUrl";
import { STORE_ADDRESS, STORE_ADDRESS_LINE } from "@/lib/storeAddress";
import { STORE_HOURS_DISPLAY } from "@/lib/storeHours";
import { pageHelloText, storeWhatsAppUrl } from "@/lib/whatsapp";
import { getStoreWhatsAppNumber } from "@/lib/storeWhatsAppServer";
import { ThirdPartyBrandNotice } from "@/components/layout/ThirdPartyBrandNotice";
import { STORE_CNPJ, STORE_LEGAL_NAME } from "@/lib/storeIdentity";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Sobre a Mix Novidades | Loja física em Boa Vista - RR",
  description:
    "Conheça a Mix Novidades: loja física em Boa Vista - RR há mais de 23 anos, com endereço, telefone, horários e como funciona o pedido pelo WhatsApp.",
  alternates: { canonical: "/sobre" },
};

// Página de transparência (auditoria Google Ads, 11/12/2026) — prioridade
// máxima da correção: quem é a loja, onde fica e quem responde por ela.
// Só fatos conhecidos; CNPJ e razão social confirmados pelo Welder em
// 11/12/2026 (src/lib/storeIdentity.ts).
export default async function SobrePage() {
  const whatsappNumber = await getStoreWhatsAppNumber();
  const whatsappUrl = storeWhatsAppUrl(
    whatsappNumber,
    pageHelloText(`${SITE_URL}/sobre`)
  );

  return (
    <main className="bg-slate-50 min-h-screen">
      <section className="bg-[#FDECEC] py-16">
        <div className="container mx-auto px-4 max-w-4xl">
          <h1 className="text-4xl md:text-5xl font-black text-[#6B0F1A] mb-4">
            Sobre a Mix Novidades
          </h1>
          <p className="text-lg text-slate-700 leading-relaxed">
            A Mix Novidades é uma loja física de bairro em Boa Vista, Roraima,
            aberta desde 2003, com mais de 23 anos de história. Vendemos
            presentes, embalagens, papelaria, canecas, brinquedos, utilidades e
            itens para festas. É uma loja de família: a proprietária cuida da
            loja, e o filho dela, Welder, é quem cuida da divulgação, do site e
            das redes sociais — por isso é ele quem você pode ver respondendo
            online.
          </p>
        </div>
      </section>

      <section className="py-12">
        <div className="container mx-auto px-4 max-w-4xl space-y-10">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 md:p-8 space-y-5">
            <h2 className="text-2xl font-black text-slate-800">
              Identificação da loja
            </h2>
            <p className="flex items-start gap-3 text-slate-700">
              <MapPin className="shrink-0 mt-0.5 text-[#B30F1F]" size={20} />
              <span>
                {STORE_ADDRESS_LINE}
                <br />
                CEP {STORE_ADDRESS.postalCode}
              </span>
            </p>
            <p className="flex items-center gap-3 text-slate-700">
              <Phone className="shrink-0 text-[#B30F1F]" size={20} />
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#B30F1F] underline">
                +55 95 98424-4194
              </a>
            </p>
            <p className="text-slate-700">
              <span className="font-semibold text-slate-800">Razão social:</span>{" "}
              {STORE_LEGAL_NAME}
              <br />
              <span className="font-semibold text-slate-800">CNPJ:</span>{" "}
              {STORE_CNPJ}
            </p>
            <div className="flex items-start gap-3 text-slate-700">
              <Clock className="shrink-0 mt-0.5 text-[#B30F1F]" size={20} />
              <div>
                <p className="font-semibold text-slate-800">Horário de funcionamento</p>
                {STORE_HOURS_DISPLAY.map((row) => (
                  <p key={row.label}>
                    {row.label}: {row.open} às {row.close}
                  </p>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 md:p-8 space-y-4">
            <h2 className="text-2xl font-black text-slate-800">Como funciona o pedido</h2>
            <p className="text-slate-700 leading-relaxed">
              Você pode navegar pelo catálogo do site, montar seu pedido e
              concluir pelo WhatsApp. A vitrine online não representa todo o
              estoque da loja física: disponibilidade, preço final e
              condições de retirada ou entrega são confirmados no atendimento
              antes do fechamento do pedido.
            </p>
            <p className="text-slate-700 leading-relaxed">
              Se um item não estiver publicado no site, ou se a vitrine de
              alguma categoria estiver vazia no momento, consulte a loja pelo
              WhatsApp para saber o que há em estoque.
            </p>
            <Link
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#B30F1F] px-6 py-3 font-bold text-white hover:bg-[#E3141E] transition-colors"
            >
              <MessageCircle size={18} /> Falar com a loja no WhatsApp
            </Link>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 md:p-8 space-y-4">
            <h2 className="text-2xl font-black text-slate-800">Transparência</h2>
            <ThirdPartyBrandNotice />
            <p className="text-sm leading-relaxed text-slate-600">
              Preços e disponibilidade exibidos no site podem mudar conforme o
              estoque da loja física. Nenhuma compra é concluída sem a
              confirmação do atendimento pelo WhatsApp.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
