// Máscara do telefone no carrinho: (95) 98424-4194.
// O hífen só entra quando já tem número depois dele; antes, apagar o hífen
// do fim recolocava ele na hora e a pessoa não conseguia corrigir o número.
export function maskPhone(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  // O celular começa com 9 depois do DDD e tem um dígito a mais que o fixo.
  const split = rest.startsWith("9") ? 5 : 4;
  if (rest.length <= split) return `(${ddd}) ${rest}`;
  return `(${ddd}) ${rest.slice(0, split)}-${rest.slice(split)}`;
}
