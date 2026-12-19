import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";

// Extrai `whatsappNumber` de um documento cru de `settings/general` (#597).
// Campo ausente, tipo inválido ou string só com espaços devolve `undefined`
// para que `storeWhatsAppUrl` caia no DEFAULT_STORE_WHATSAPP sem lançar.
export function resolveWhatsAppNumber(data: unknown): string | undefined {
  if (data == null || typeof data !== "object" || Array.isArray(data)) {
    return undefined;
  }
  const raw = (data as Record<string, unknown>).whatsappNumber;
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return /\d/.test(trimmed) ? trimmed : undefined;
}

// Leitura server-only de `settings/general.whatsappNumber` (#597).
// Nunca lança: em ausência de doc, campo inválido ou falha do Firestore
// (ex.: build CI com credencial dummy), devolve `undefined` para o chamador
// cair no número padrão via `storeWhatsAppUrl`.
export async function getStoreWhatsAppNumber(): Promise<string | undefined> {
  try {
    const snap = await getDoc(doc(db, "settings", "general"));
    if (!snap.exists()) {
      return undefined;
    }
    return resolveWhatsAppNumber(snap.data());
  } catch {
    return undefined;
  }
}
