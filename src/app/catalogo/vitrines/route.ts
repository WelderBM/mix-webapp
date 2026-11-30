import { getHomeStorefront } from "@/lib/homeStorefront";

// Recuperação do HTML de build sem dados. Só a resposta bem-sucedida é
// armazenada na borda. Uma falha passageira pode ser repetida de imediato.
export async function GET() {
  try {
    const { shelves } = await getHomeStorefront();
    return Response.json({ shelves }, {
      headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=600" },
    });
  } catch (error) {
    console.error("Erro ao recuperar vitrines:", error);
    return Response.json({ error: "Vitrines temporariamente indisponíveis" }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
