import type { Product } from "@/types";
import { productSpecs } from "@/lib/productSpecs";
import { STORE_ADDRESS, STORE_CITY_LINE } from "@/lib/storeAddress";
import { STORE_HOURS_DISPLAY } from "@/lib/storeHours";

// Ficha técnica + "Como comprar na Mix" na página de produto (#455 fatia 2,
// checklist de boas práticas aceito pelo dono em 28/11). Lê só dados que já
// existem: atributos do produto, endereço único (#448), horário (#418) e a
// regra de pagamento (Pix ou dinheiro na entrega, #450).
export function ProductDetails({ product }: { product: Product }) {
  const specs = productSpecs(product);
  return (
    <div className="mt-6 space-y-6 border-t pt-6">
      {specs.length > 0 && (
        <section aria-labelledby="ficha-tecnica">
          <h2 id="ficha-tecnica" className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-700">
            Detalhes
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {specs.map((s) => (
              <div key={s.label} className="contents">
                <dt className="text-slate-600">{s.label}</dt>
                <dd className="font-medium text-slate-900">{s.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section aria-labelledby="como-comprar" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
        <h2 id="como-comprar" className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-700">
          Como comprar na Mix
        </h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <b>Entrega em {STORE_ADDRESS.city}</b> por motoboy: pague com Pix ou dinheiro.
          </li>
          <li>
            <b>Retirada na loja</b>: {STORE_ADDRESS.street}, {STORE_ADDRESS.neighborhood}, {STORE_CITY_LINE}. Pix,
            dinheiro ou cartão.
          </li>
          <li>
            <b>Horário</b>:{" "}
            {STORE_HOURS_DISPLAY.map((h) => `${h.label} ${h.open} às ${h.close}`).join(" · ")}.
          </li>
          <li>A gente confirma o pedido e o valor da entrega pelo WhatsApp.</li>
        </ul>
      </section>
    </div>
  );
}
