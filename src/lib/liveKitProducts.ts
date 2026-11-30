import { collection, documentId, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { isKitAvailable } from "@/lib/customerCatalog";
import type { AssembledKitProduct, KitRecipe, Product } from "@/types";

export const DOCUMENT_ID_IN_LIMIT = 30;

export async function fetchByIds<T extends { id: string }>(
  collectionName: "products" | "kit_recipes",
  ids: string[],
): Promise<T[]> {
  const unique = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0 && !id.includes("/")))];
  const requests = [];
  for (let i = 0; i < unique.length; i += DOCUMENT_ID_IN_LIMIT) {
    const batch = unique.slice(i, i + DOCUMENT_ID_IN_LIMIT);
    requests.push(getDocs(query(collection(db, collectionName), where(documentId(), "in", batch))));
  }
  const snapshots = await Promise.all(requests);
  return snapshots.flatMap((snapshot) => snapshot.docs.map((doc) => ({
    ...doc.data(), id: doc.id,
  }) as T));
}

// A Venda Garantida só precisa das receitas dos kits candidatos e das peças
// que a regra consulta. Os produtos presentes no recorte não são relidos.
export async function filterLiveKitProducts(products: Product[]): Promise<Product[]> {
  const candidates = products.filter((product) => !product.disabled);
  const kits = candidates.filter((product): product is AssembledKitProduct => product.type === "ASSEMBLED_KIT");
  if (!kits.length) return candidates;

  const recipes = await fetchByIds<KitRecipe>("kit_recipes", kits.map((kit) => kit.recipeId));
  const recipesById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const alreadyLoaded = new Set(products.map((product) => product.id));
  const componentIds = recipes
    .filter((recipe) => !recipe.disabled)
    .flatMap((recipe) => recipe.components
      .filter((component) => component.type === "LAÇO_PRONTO" ||
        (component.required && (component.type === "BASE" || component.type === "FILLER")))
      .map((component) => component.componentId))
    .filter((id) => !alreadyLoaded.has(id));
  const components = await fetchByIds<Product>("products", componentIds);
  const knownProducts = [...products, ...components];

  return candidates.filter((product) => {
    if (product.type !== "ASSEMBLED_KIT") return true;
    if (product.recipeId == null) return false;
    const recipe = recipesById.get(product.recipeId);
    return recipe != null && isKitAvailable(product as AssembledKitProduct, recipe, knownProducts);
  });
}
