import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/ui/page-header";
import { Button, ButtonLink } from "@/components/ui/button";
import { Table, THead, TBody, TR, TH, TD, TableEmpty } from "@/components/ui/table";
import { calculatePricesForProducts } from "@/lib/pricing";
import { getConditionsView } from "@/server/catalog/client-conditions";
import { resolveCommercialClientId } from "@/lib/client-context";
import { getGlobalMarginPercent } from "@/lib/settings";
import { formatUsd } from "@/lib/utils";
import { removeWishlistItem } from "@/server/actions/wishlist";
import { createRequestDraft } from "@/server/actions/requests";
import { CUSTOMER_ORDERS_ENABLED } from "@/lib/customer-orders";
import { canUseFeature } from "@/lib/portal-access";
import { getViewerPortalAccess } from "@/server/portal-access-viewer";
import { portalPriceHiddenPredicate, portalProductPredicate } from "@/server/portal-access";
import { FeatureUnavailable } from "@/components/portal/feature-unavailable";

export default async function ListDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const viewer = await getViewerPortalAccess();
  if (!canUseFeature(viewer.access, "favorites")) return <FeatureUnavailable title="Mis listas" />;
  const allowed = await portalProductPredicate(viewer.clientId);
  // Función «Ver precios» apagada o marca/rubro «Sin precios»: ese producto sale «a consultar».
  const priceHidden = await portalPriceHiddenPredicate(viewer.clientId);
  const featurePrices = canUseFeature(viewer.access, "prices");
  const saved = await prisma.wishlist.findFirst({
    where: { id, userId: user.id },
    include: {
      items: {
        include: { product: { include: { brand: true } } },
      },
    },
  });
  if (!saved) notFound();
  // Lo guardado antes de una restricción (o dado de baja) no se muestra.
  const list = { ...saved, items: saved.items.filter((i) => i.product.isActive && allowed(i.product)) };

  const commercialClientId = await resolveCommercialClientId(user.id);
  const globalMargin = await getGlobalMarginPercent();
  const prices = !featurePrices ? new Map<string, { finalPriceUsd: number }>() : await calculatePricesForProducts(
    list.items.map((i) => ({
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

  // Con algún producto «a consultar» no se muestra un subtotal que no cierra.
  const showPrices = featurePrices && !list.items.some((i) => priceHidden(i.product));
  const subtotal = list.items.reduce(
    (acc, i) => acc + (prices.get(i.product.id)?.finalPriceUsd ?? 0) * i.quantity,
    0
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={list.name}
        description={showPrices ? `${list.items.length} producto(s) · Subtotal estimado ${formatUsd(subtotal)}` : `${list.items.length} producto(s)`}
        actions={
          <>
            <ButtonLink href="/portal/lists" variant="outline" size="sm">
              ← Volver
            </ButtonLink>
            {CUSTOMER_ORDERS_ENABLED && list.items.length > 0 ? (
              <form action={createRequestDraft}>
                <input type="hidden" name="fromWishlistId" value={list.id} />
                <input type="hidden" name="type" value="QUOTE" />
                <Button type="submit">Agregar lista a mi pedido</Button>
              </form>
            ) : null}
          </>
        }
      />

      {list.items.length === 0 ? (
        <TableEmpty message="Esta lista todavía no tiene productos." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Producto</TH>
              <TH>Marca</TH>
              <TH>Cantidad</TH>
              <TH className="text-right">Precio U.</TH>
              <TH className="text-right">Subtotal</TH>
              <TH></TH>
            </TR>
          </THead>
          <TBody>
            {list.items.map((item) => {
              const price = prices.get(item.product.id)?.finalPriceUsd ?? 0;
              const itemPrice = featurePrices && !priceHidden(item.product);
              return (
                <TR key={item.id}>
                  <TD>
                    <Link href={`/portal/products/${item.product.id}`} className="hover:underline">
                      {item.product.normalizedName}
                    </Link>
                  </TD>
                  <TD>{item.product.brand?.name || "—"}</TD>
                  <TD>{item.quantity}</TD>
                  <TD className="text-right">{itemPrice ? formatUsd(price) : "A consultar"}</TD>
                  <TD className="text-right">{itemPrice ? formatUsd(price * item.quantity) : "—"}</TD>
                  <TD className="text-right">
                    <form action={removeWishlistItem}>
                      <input type="hidden" name="itemId" value={item.id} />
                      <Button variant="ghost" size="sm" type="submit" className="text-destructive">
                        Quitar
                      </Button>
                    </form>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </div>
  );
}
