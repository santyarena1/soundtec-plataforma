import Link from "next/link";
import type { Metadata } from "next";
import { parseCompareIds } from "@/lib/compare/selection";
import { loadCompareData, toCompareColumnView } from "@/server/catalog/compare";
import { CompareView } from "@/components/compare/compare-view";
import { isPresentationModeOn } from "@/lib/presentation-mode-server";
import { getViewerPortalAccess } from "@/server/portal-access-viewer";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  // Modo presentación: sin «| SOUNDTEC» en la pestaña.
  return { title: isPresentationModeOn() ? { absolute: "Comparar productos" } : "Comparar productos", robots: { index: false } };
}

/** Comparación del catálogo público: fichas lado a lado, sin precios (se ven con cuenta). */
export default async function PublicComparePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const ids = parseCompareIds(params.ids);
  const presentation = isPresentationModeOn();
  // Modo presentación: solo lo que la cuenta del cliente puede ver.
  const viewer = presentation ? await getViewerPortalAccess() : null;
  const accessClientId = viewer?.isPortalClient ? viewer.clientId : null;
  const data = await loadCompareData(ids, { commercialClientId: null, userId: null, isAdmin: false, publicMode: true, accessClientId });
  const columns = data.columns.map((c) => toCompareColumnView(c, "/catalogo"));
  return (
    <CompareView
      // Modo presentación: ni carteles comerciales ni etiquetas (Liquidación, Precio especial…) viajan a la página.
      columns={presentation ? columns.map((c) => ({ ...c, tag: null, labels: [] })) : columns}
      specs={data.specs}
      basePath="/catalogo/comparar"
      catalogHref="/catalogo"
      memoryKey="public"
      hidePrice={presentation}
      noPriceNote={
        presentation ? undefined : (
          <Link href="/solicitar-cuenta" className="font-medium text-primary hover:underline">
            Precio para clientes con cuenta
          </Link>
        )
      }
    />
  );
}
