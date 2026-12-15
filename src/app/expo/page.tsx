import { prisma } from "@/lib/prisma";
import { ExpoExperience } from "@/components/expo/expo-experience";
import type { ChatProduct } from "@/components/expo/types";
import { ogMeta, siteCardUrl } from "@/lib/og/meta";
import { suggestedQuestionsFor } from "@/server/assistant/suggestions";
import type { Prisma } from "@prisma/client";
import { canUseFeature } from "@/lib/portal-access";
import { getViewerPortalAccess } from "@/server/portal-access-viewer";
import { FeatureUnavailable } from "@/components/portal/feature-unavailable";

export const metadata = {
  title: "Soundtec en la expo",
  ...ogMeta({ title: "Soundtec en la expo", description: "Conocé nuestras marcas y sus productos con ficha técnica.", image: siteCardUrl("expo") }),
};

export const dynamic = "force-dynamic";

/**
 * `/expo?product=<id|slug>` es el destino de los QR de producto: arranca la
 * conversación con ese producto como contexto.
 */
async function resolveInitialProduct(raw: string | undefined, scope: Prisma.ProductWhereInput = {}): Promise<ChatProduct | null> {
  const value = (raw ?? "").trim();
  if (!value || value.length > 120) return null;
  try {
    const product = await prisma.product.findFirst({
      where: {
        isActive: true,
        // Usuario del portal con marcas o rubros restringidos: solo lo que su cuenta ve.
        AND: [scope],
        OR: [
          { id: value },
          { urlSlug: value },
          { internalSku: { equals: value, mode: "insensitive" } },
          { modelNumber: { equals: value, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        normalizedName: true,
        originalName: true,
        brand: { select: { name: true } },
        images: {
          select: { url: true },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          take: 1,
        },
      },
    });
    if (!product) return null;
    return {
      id: product.id,
      name: product.normalizedName || product.originalName,
      brandName: product.brand?.name ?? null,
      imageUrl: product.images[0]?.url ?? null,
      href: `/catalogo/${product.id}`,
    };
  } catch {
    return null;
  }
}

export default async function ExpoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = Array.isArray(params.product) ? params.product[0] : params.product;
  const from = Array.isArray(params.from) ? params.from[0] : params.from;
  // «Qué puede ver y usar» del usuario del portal (visitantes y equipo: sin cambios).
  const viewer = await getViewerPortalAccess();
  if (!canUseFeature(viewer.access, "assistant")) {
    return (
      <div className="container-page py-10">
        <FeatureUnavailable title="Soundtec AI" />
      </div>
    );
  }
  const initialProduct = await resolveInitialProduct(raw, viewer.productWhere);
  // Preguntas sugeridas según de dónde llega: portal, catálogo público o la Expo (QR).
  const suggestions = await suggestedQuestionsFor(from === "portal" ? "portal" : from === "catalogo" ? "catalogo" : "expo");

  // `/expo?from=portal`: llega un usuario con cuenta desde el catálogo del
  // portal. No se le pide contacto y el botón vuelve a su catálogo.
  if (from === "portal") {
    return (
      <ExpoExperience
        initialProduct={initialProduct}
        logoUrl="/landing/logo_soundtec.png"
        surface="PUBLIC"
        backHref="/portal/products"
        backLabel="Volver al catálogo"
        productBase="/portal/products"
        suggestions={suggestions}
      />
    );
  }
  return <ExpoExperience initialProduct={initialProduct} logoUrl="/landing/logo_soundtec.png" suggestions={suggestions} />;
}
