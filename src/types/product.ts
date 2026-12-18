export type ProductType =
  | "BASE_CONTAINER"
  | "STANDARD_ITEM"
  | "FILLER"
  | "ACCESSORY"
  | "WRAPPER"
  | "RIBBON"
  | "ASSEMBLED_KIT";

export type Unit = "m" | "un" | "pct";
export type LacoModelType = "BOLA" | "BORBOLETA" | "PUXAR";
export type CapacityRef = "P" | "M" | "G";
export type RibbonRollStatus = "FECHADO" | "ABERTO";

export interface RibbonInventory {
  status: RibbonRollStatus;
  remainingMeters: number;
  totalRollMeters: number;
}

export interface ProductVariant {
  id: string;
  type: string; // ex: "Tamanho", "Cor" — texto livre, catálogo sugerido na UI
  name: string; // ex: "G", "Azul"
  price?: number; // sem valor, cai pro Product.price
  // Preço à vista opcional em reais (dinheiro, débito ou Pix), valor exato
  // sem porcentagem nem arredondamento (#520). Só vale quando finito, positivo
  // e menor que o preço regular efetivo da variante. Variante sem `cashPrice`
  // nunca herda desconto do produto pai.
  cashPrice?: number;
  inStock: boolean;
  imageId?: string; // referencia ProductImage.id de uma imagem já enviada do produto
  imageUrl?: string; // preenchido a partir da imagem escolhida (imageId)
  // Presente só em variações geradas por combinação de dimensões (ex: Tamanho ×
  // Cor) — { Tamanho: "GG", Cor: "Vermelho" }. `type`/`name` continuam sendo
  // preenchidos automaticamente a partir daqui, então qualquer consumidor que já
  // lê `type`/`name` (carrinho, pedidos, WhatsApp) não precisa saber que isso existe.
  attributes?: Record<string, string>;
}

export interface ProductImage {
  id: string;
  url: string;
  isCover: boolean;
  label?: string; // e.g., "Versão Azul", "Vista Lateral"
}

export interface Product {
  id: string;
  name: string;
  description?: string;
  // Opcional de propósito — não existe valor numérico que signifique
  // "ainda não precificado" sem virar sentinela ambíguo (ver #52/#53 em
  // docs/claude-lessons.md). Nunca leia `.price`/`.rollPrice` direto fora de
  // src/lib/ribbon-pricing.ts; passe pelos predicados/funções de lá.
  price?: number;
  rollPrice?: number;
  // Preço à vista opcional em reais (dinheiro, débito ou Pix), valor exato sem
  // porcentagem nem arredondamento (#520). Separado de `originalPrice`
  // (promoção). `cashRollPrice` vale só para fita em rolo fechado (`FECHADO`) e
  // nunca cai para metro; `cashPrice` não é derivado automaticamente de
  // `cashRollPrice`. Leia sempre via src/lib/cash-pricing.ts.
  cashPrice?: number;
  cashRollPrice?: number;
  originalPrice?: number;
  type: ProductType;
  category: string;
  subcategory?: string;
  images?: ProductImage[]; // New support for multiple images
  imageUrl?: string; // Legacy support (computed from Cover)
  unit: Unit;
  inStock: boolean;
  disabled: boolean;
  itemSize?: number;
  capacity?: number;
  capacityRef?: CapacityRef;
  canBeSoldAsRoll?: boolean;
  isAvailableForCustomBow?: boolean;
  ribbonInventory?: RibbonInventory;
  isKitBase?: boolean;
  laçoType?: LacoModelType;
  variants?: ProductVariant[];
  width?: number;
  height?: number;
  depth?: number;
  weight?: number;

  kitStyle?: string;
  requiredWrapperSize?: string;
  wrapperSize?: string;
  recipeId?: string;
  kitBasePrice?: number;

  // Eixo many-to-many pra recortes temporais/comerciais (issue #68) — "Dia
  // das Mães", "Até R$50", etc. Separado de `category`/`type`: se muda com
  // estação ou promoção, não é categoria. Guarda NOMES de `tags/{id}` (mesmo
  // padrão de `category`, que guarda o nome, não o id), selecionados de um
  // catálogo gerenciado (TagManager) — nunca texto livre no wizard. NUNCA
  // inclui as tags de sistema (`novidades`/`promocao`, ver
  // src/lib/productTags.ts) — essas são calculadas em memória, não
  // persistidas como texto no produto.
  tags?: string[];

  // Timestamp de criação, gravado só uma vez (na criação, nunca
  // sobrescrito em edição). Tipado como `any` seguindo o mesmo padrão já
  // usado em `Order.timestamp` (src/types/order.ts) pro Firebase Server
  // Timestamp — chega como `Timestamp` do Firestore em leitura real, nunca
  // como number/Date direto. Produto legado (dado real de produção
  // confirmado sem este campo) não tem `createdAt` — todo consumidor deve
  // tratar a ausência com guard explícito, nunca `||`/comparação implícita.
  createdAt?: any;

  // Código do produto no Noturno (sistema da loja física), gravado quando o
  // produto nasce da fila de lançamento (#200). Vincula reimportações do
  // Noturno ao produto publicado (estoque, #202).
  sourceCode?: string;
  // Marca do produto (do Noturno, #55). Ausente quando o Noturno traz uma
  // marca genérica ("DIVERSOS"). Vai para os dados do Google (JSON-LD).
  brand?: string;
  // Medida com unidade reconhecida na descrição do balão no Noturno.
  balloonSizeLabel?: string;
  // Fita "p/ metro" criada ao abrir um rolo (#413): id do rolo fechado de
  // origem. O rolo fechado não muda; só um "p/ metro" ativo por rolo.
  openedFromId?: string;
  // "Encerrar rolo" (#413): metragem que sobrou quando o rolo foi encerrado
  // e quando (texto ISO). Registra a perda em vez de sumir em silêncio.
  closedWithMeters?: number;
  closedAt?: string;
  // true quando foi "Devolver ao rolo fechado" (desfez a abertura), não perda.
  returnedToRoll?: boolean;

  // Fita já conferida em "Trocar desenhos por fotos" (trocada ou mantida de
  // propósito): sai da lista e não gasta busca de novo. A imagem de antes
  // fica em `previousImageUrl` para dar para voltar atrás.
  photoChecked?: boolean;
  previousImageUrl?: string;

  // Unidades dentro do pacote quando `unit === "pct"` (ex.: saco "PT C/100"
  // → 100). Sem isto a loja só mostra "pct", e o revendedor não sabe quanto
  // vem. Ausente = pacote de quantidade não informada (produto legado).
  packQty?: number;
}
export interface AssembledKitProduct extends Product {
  type: "ASSEMBLED_KIT";
  recipeId: string;
  kitBasePrice: number;
}
