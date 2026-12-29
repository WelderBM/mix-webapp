import {
  Banknote,
  MapPin,
  MessageCircle,
  PackageCheck,
  ShoppingBag,
  Store,
} from "lucide-react";
import { STORE_ADDRESS, STORE_CITY_LINE } from "@/lib/storeAddress";

const PURCHASE_STEPS = [
  {
    number: 1,
    title: "Escolhe no site",
    description:
      "Navegue pelo catálogo, escolha seus itens e monte o pedido pelo site.",
    icon: ShoppingBag,
    iconClassName: "text-brand",
  },
  {
    number: 2,
    title: "Confirma no WhatsApp",
    description:
      "A loja confirma os itens, a retirada ou entrega e o pagamento no atendimento.",
    icon: MessageCircle,
    iconClassName: "text-green-700",
  },
  {
    number: 3,
    title: "Paga e retira ou recebe",
    description: `Paga no Pix ou dinheiro e retira na loja ou recebe em ${STORE_ADDRESS.city}.`,
    icon: Banknote,
    iconClassName: "text-brand",
  },
] as const;

const STORE_HIGHLIGHTS = [
  {
    title: "Loja física desde 2003",
    description: `Mais de 23 anos em ${STORE_ADDRESS.city}. Hoje na ${STORE_ADDRESS.street}, ${STORE_ADDRESS.neighborhood}.`,
    icon: Store,
    iconClassName: "text-brand",
  },
  {
    title: "Retirada na loja",
    description:
      "Monte seu pedido pelo site e retire direto na nossa loja física quando estiver pronto.",
    icon: PackageCheck,
    iconClassName: "text-brand",
  },
  {
    title: `Entrega em ${STORE_ADDRESS.city}`,
    description: `Receba seu pedido em ${STORE_ADDRESS.city}, com entrega combinada no atendimento.`,
    icon: MapPin,
    iconClassName: "text-brand",
  },
  {
    title: "Atendimento pelo WhatsApp",
    description:
      "Fale direto com a equipe pelo WhatsApp para tirar dúvidas e confirmar cada detalhe.",
    icon: MessageCircle,
    iconClassName: "text-green-700",
  },
] as const;

export function HomeTrustBlocks() {
  return (
    <div className="space-y-6">
      <section
        aria-labelledby="home-como-comprar-title"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-secondary">
            Passo a passo
          </p>
          <h2
            id="home-como-comprar-title"
            className="mt-1 text-xl font-bold tracking-tight text-brand-accent sm:text-2xl"
          >
            Como comprar
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Pedido simples pelo site com confirmação direta da nossa loja.
          </p>
        </div>

        <ol className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          {PURCHASE_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <li
                key={step.number}
                className="flex min-w-0 flex-col rounded-xl border border-brand-accent/10 bg-brand-soft/40 p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-secondary text-sm font-bold text-white"
                  >
                    {step.number}
                  </span>
                  <Icon
                    size={20}
                    className={`shrink-0 ${step.iconClassName}`}
                    aria-hidden="true"
                  />
                </div>
                <h3 className="mt-3 text-base font-semibold text-slate-900">
                  {step.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                  {step.description}
                </p>
              </li>
            );
          })}
        </ol>
      </section>

      <section
        aria-labelledby="home-por-que-mix-title"
        className="rounded-2xl border border-brand-accent/15 bg-brand-soft/60 p-5 shadow-sm sm:p-6"
      >
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-secondary">
            Mix Novidades
          </p>
          <h2
            id="home-por-que-mix-title"
            className="mt-1 text-xl font-bold tracking-tight text-brand-accent sm:text-2xl"
          >
            Por que a Mix
          </h2>
          <p className="mt-1 text-sm text-slate-700">
            Tradição em {STORE_CITY_LINE}, com atendimento próximo do pedido à
            entrega.
          </p>
        </div>

        <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STORE_HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.title}
                className="flex min-w-0 flex-col rounded-xl border border-brand-accent/10 bg-white p-4"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-soft">
                  <Icon
                    size={20}
                    className={item.iconClassName}
                    aria-hidden="true"
                  />
                </span>
                <h3 className="mt-3 text-base font-semibold text-slate-900">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                  {item.description}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
