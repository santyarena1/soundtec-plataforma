import Link from "next/link";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { calculatePricesForProducts } from "@/lib/pricing";
import { getConditionsView } from "@/server/catalog/client-conditions";
import { resolveCommercialClientId } from "@/lib/client-context";
import { getGlobalMarginPercent } from "@/lib/settings";
import { formatUsd } from "@/lib/utils";
import { Heart, Trash2 } from "lucide-react";
import { removeWishlistItem } from "@/server/actions/wishlist";
import { createRequestDraft } from "@/server/actions/requests";
import { CUSTOMER_ORDERS_ENABLED } from "@/lib/customer-orders";
import { productCoverImageInclude } from "@/lib/product-cover-image";
import { canUseFeature } from "@/lib/portal-access";
import { getViewerPortalAccess } from "@/server/portal-access-viewer";
import { portalPriceHiddenPredicate, portalProductPredicate } from "@/server/portal-access";
import { FeatureUnavailable } from "@/components/portal/feature-unavailable";

export const metadata = { title: "Favoritos" };

export default async function WishlistPage() {
  const user = await requireUser();
  // «Qué puede ver y usar» de su empresa: sin favoritos, la pantalla no se abre; sin precios, «a consultar».
  const viewer = await getViewerPortalAccess();
  if (!canUseFeature(viewer.access, "favorites")) return <FeatureUnavailable title="Favoritos" />;
  const allowed = await portalProductPredicate(viewer.clientId);
  // Función «Ver precios» apagada o marca/rubro «Sin precios»: ese producto sale «a consultar».
  const priceHidden = await portalPriceHiddenPredicate(viewer.clientId);
  const showPrices = canUseFeature(viewer.access, "prices");
  const saved = await prisma.wishlist.findFirst({
    where: { userId: user.id, isDefault: true },
    include: {
      items: {
        include: {
          product: {
            include: { brand: true, images: productCoverImageInclude },
          },
        },
      },
    },
  });

  // Lo guardado antes de una restricción (o un producto dado de baja) no se muestra.
  const wishlist = saved ? { ...saved, items: saved.items.filter((i) => i.product.isActive && allowed(i.product)) } : null;
  if (!wishlist || wishlist.items.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Favoritos" description="Productos que marcaste como favoritos desde el catálogo." />
        <EmptyState
          icon={<Heart className="h-5 w-5" />}
          title="Aún no tenés favoritos"
          description="Marcá productos como favoritos desde el catálogo y aparecerán acá."
          action={<ButtonLink href="/portal/products">Ir al catálogo</ButtonLink>}
        />
      </div>
    );
  }

  const commercialClientId = await resolveCommercialClientId(user.id);
  const globalMargin = await getGlobalMarginPercent();
  const prices = !showPrices ? new Map<string, { finalPriceUsd: number }>() : await calculatePricesForProducts(
    wishlist.items.map((i) => ({
      productId: i.product.id,
      baseCostUsd: Number(i.product.baseCostUsd),
      brandId: i.product.brandId,
      distributorId: i.product.distributorId,
      categoryId: i.product.categoryId,
      familyId: i.product.familyId,
      productDiscountPercent: i.product.discountPercent ? Number(i.product.discountPercent) : null,
      tariffDutyPercent: i.product.tariffDutyPercent ? Number(i.product.tariffDutyPercent) : null,
      coefNac: i.product.coefNac != null ? Number(i.product.coefNac) : null,
      coefVta: i.product.coefVta != null ? Number(i.product.coefVta) : null,
      coefVtaFob: i.product.coefVtaFob != null ? Number(i.product.coefVtaFob) : null,
      ivaPercent: i.product.ivaPercent != null ? Number(i.product.ivaPercent) : null,
      impIntPercent: i.product.impIntPercent != null ? Number(i.product.impIntPercent) : null,
    })),
    // «Activá tus descuentos»: lista o con las condiciones de su empresa, como en el catálogo.
    (await getConditionsView(user.id, commercialClientId)).priceClientId,
    globalMargin
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Favoritos"
        description={`${wishlist.items.length} producto(s) marcados como favoritos.`}
        actions={
          // Pedidos apagados (src/lib/customer-orders.ts): sin «Solicitar cotización».
          CUSTOMER_ORDERS_ENABLED ? (
            <form action={createRequestDraft}>
              <input type="hidden" name="fromWishlistId" value={wishlist.id} />
              <input type="hidden" name="type" value="QUOTE" />
              <Button type="submit">Solicitar cotización con todos</Button>
            </form>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {wishlist.items.map((item) => (
          <Card key={item.id} className="flex flex-col">
            <Link href={`/portal/products/${item.product.id}`} className="block">
              <div className="aspect-[4/3] overflow-hidden rounded-t-lg bg-white">
                {item.product.images[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.product.images[0].url}
                    alt={item.product.normalizedName}
                    className="h-full w-full object-contain"
                  />
                ) : null}
              </div>
            </Link>
            <CardContent className="flex flex-1 flex-col gap-2 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                {item.product.brand?.name || "—"}
              </p>
              <Link
                href={`/portal/products/${item.product.id}`}
                title={item.product.normalizedName}
                className="mt-0.5 block min-h-[3.75rem] line-clamp-3 w-full text-sm font-semibold leading-5 hover:underline"
              >
                {item.product.normalizedName}
              </Link>
              <p className="mt-auto text-lg font-semibold">
                {showPrices && !priceHidden(item.product) ? formatUsd(prices.get(item.product.id)?.finalPriceUsd ?? 0) : <span className="text-base font-medium text-muted-foreground">Precio a consultar</span>}
              </p>
              <form action={removeWishlistItem}>
                <input type="hidden" name="itemId" value={item.id} />
                <Button variant="ghost" size="sm" type="submit" className="text-destructive hover:bg-destructive/10">
                  <Trash2 className="h-4 w-4" /> Quitar
                </Button>
              </form>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
