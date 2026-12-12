// Aviso de transparência sobre marcas de terceiros (auditoria Google Ads,
// 11/12/2026). Texto cauteloso de propósito: não afirma revenda autorizada
// nem qualquer vínculo oficial — só a independência da loja.
export function ThirdPartyBrandNotice({ className = "" }: { className?: string }) {
  return (
    <p className={`text-sm leading-relaxed text-slate-600 ${className}`}>
      <strong className="text-slate-800">Marcas de terceiros:</strong> Natura, Claro e
      demais marcas citadas neste site pertencem aos seus respectivos titulares. A Mix
      Novidades é uma loja varejista independente, sem afiliação, patrocínio
      ou endosso oficial dessas marcas. A menção a elas neste site serve
      apenas para identificar produtos ou serviços que podem estar
      disponíveis na loja, sempre conforme o estoque e as condições
      confirmados no atendimento.
    </p>
  );
}
