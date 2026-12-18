import { GALLERY_IMAGE_ORDER, GALLERY_VIDEO_ORDER } from "@/lib/product-media";
import { optimizedImage } from "@/lib/image-url";
import { CategoryPath } from "@/components/catalog/category-path";
import { productCategoryCrumbs } from "@/lib/category-tree";
import { hasConfigurator, productSubtitle, productTitle, tangoCode } from "@/lib/product-display";
import { isCatalogModeOn } from "@/lib/catalog-mode";
import { isPresentationModeOn } from "@/lib/presentation-mode-server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { customerHiddenCategoryIds } from "@/lib/customer-hidden-categories";
import { customerCategoryName } from "@/lib/tango-only";
import type { Metadata } from "next";
import { ogImageUrl, ogMeta } from "@/lib/og/meta";
import { prisma } from "@/lib/prisma";
import { getViewerSession } from "@/lib/auth-helpers";
import { productCoverImageInclude } from "@/lib/product-cover-image";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { ProductGallery } from "@/app/portal/products/[id]/product-gallery";
import { ProductRichInfo } from "@/app/portal/products/[id]/product-rich-info";
import { ProductAccountCta } from "@/components/catalog/account-cta";
import { ActivityBeacon } from "@/components/activity/activity-beacon";
import { ArrowLeft, ArrowRight, FileText, Lock, Package } from "lucide-react";
import { BackToCatalogLink } from "@/components/catalog/catalog-memory";
import { MoreFromSeries } from "@/components/catalog/more-from-series";
import { getMoreFromSeries } from "@/lib/catalog";
import { ProductKeyFeatures } from "@/components/catalog/product-key-features";
import { AdminQuickEdit } from "@/components/admin-quick-edit/admin-quick-edit";
import { canUseFeature } from "@/lib/portal-access";
import { portalProductPredicate } from "@/server/portal-access";
import { getViewerPortalAccess } from "@/server/portal-access-viewer";

export const dynamic = "force-dynamic";

const RELATION_SECTIONS: Array<{ kind: string; title: string; hint: string }> = [
  { kind: "INCLUDED", title: "Incluido en la caja", hint: "Viene con el producto." },
  { kind: "ACCESSORY", title: "Accesorios compatibles", hint: "Complementos que el fabricante lista para este producto." },
  { kind: "COMPATIBLE", title: "Compatible con", hint: "Productos de nuestro catálogo mencionados en la ficha." },
  { kind: "MODEL_VARIANT", title: "Otros modelos de esta línea", hint: "Variantes del mismo producto." },
  { kind: "RELATED", title: "Productos relacionados", hint: "Sugeridos por el fabricante." },
];

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const product = await prisma.product.findFirst({
    where: { id, isActive: true },
    select: { normalizedName: true, modelNumber: true, originalName: true, shortDescription: true, updatedAt: true, brand: { select: { name: true } } },
  });
  if (!product) return { title: "Producto" };
  const name = productTitle(product);
  const title = `${name}${product.brand?.name ? ` · ${product.brand.name}` : ""}`;
  // Modo presentación: ni en la pestaña aparece SOUNDTEC.
  if (isPresentationModeOn()) return { title: { absolute: title }, description: productSubtitle(product) ?? null };
  const description = productSubtitle(product) ?? "Ficha técnica en el catálogo de SOUNDTEC.";
  return {
    title,
    description,
    // Tarjeta al pegar el enlace: foto, logo de la marca y nombre (nunca el precio).
    ...ogMeta({ title, description, image: ogImageUrl(`/api/og/product/${id}`, product.updatedAt), path: `/catalogo/${id}` }),
  };
}

export default async function PublicProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [product, session] = await Promise.all([
    prisma.product.findFirst({
      where: { id, isActive: true, OR: [{ brandId: null }, { brand: { hiddenFromCatalog: false } }] },
      include: {
        brand: { select: { name: true } },
        category: { select: { name: true } },
        series: { select: { id: true, name: true } },
        images: { orderBy: GALLERY_IMAGE_ORDER },
        videos: { orderBy: GALLERY_VIDEO_ORDER },
        _count: { select: { options: true } },
        accessories: {
          include: {
            accessoryProduct: {
              select: {
                id: true,
                normalizedName: true,
                shortDescription: true,
                isActive: true,
                kind: true,
                brandId: true,
                categoryId: true,
                brand: { select: { name: true } },
                images: productCoverImageInclude,
              },
            },
          },
          orderBy: [{ kind: "asc" }, { createdAt: "asc" }],
        },
      },
    }),
    getViewerSession(),
  ]);
  if (!product) notFound();
  // Rubros que solo ve el equipo (Indumentaria): no tienen ficha pública.
  if (product.categoryId && (await customerHiddenCategoryIds()).includes(product.categoryId)) notFound();
  // «Ocultar precios para mostrar a tus clientes»: solo la ficha, sin avisos de precio ni de cuenta.
  const presentation = isPresentationModeOn();
  // En modo catálogo (vendedor mostrándolo) se ve como un visitante: sin atajos al portal.
  const isLogged = !!session?.user && !isCatalogModeOn() && !presentation;
  // Usuario del portal con sesión: un producto fuera de lo que su cuenta ve no tiene ficha (tampoco por URL).
  const viewer = isLogged || (presentation && session?.user) ? await getViewerPortalAccess() : null;
  const accessClientId = viewer?.isPortalClient ? viewer.clientId : null;
  const allowed = await portalProductPredicate(accessClientId);
  if (!allowed(product)) notFound();
  const canDownload = !viewer || canUseFeature(viewer.access, "downloads");
  const portalHref = `/portal/products/${product.id}`;
  const [categoryCrumbs, moreFromSeries] = await Promise.all([
    productCategoryCrumbs(product.categoryId, { customer: true }),
    getMoreFromSeries(
      { id: product.id, lineId: product.lineId, brandId: product.brandId },
      { commercialClientId: null, userId: null, isAdmin: false, publicMode: true, accessClientId }
    ),
  ]);

  const sections = RELATION_SECTIONS.map((section) => ({
    ...section,
    items: product.accessories.filter((r) => r.kind === section.kind && r.accessoryProduct.isActive && allowed(r.accessoryProduct)),
  })).filter((section) => section.items.length > 0);

  return (
    <div className="space-y-8">
      {/* «Fichas más vistas» y «Más relevantes»: la vista la registra el navegador (los bots no cuentan). */}
      <ActivityBeacon event={{ kind: "view", productId: product.id, surface: "catalogo" }} />
      <BackToCatalogLink memoryKey="public" fallbackHref="/catalogo" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Volver al catálogo
      </BackToCatalogLink>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
        <div className="lg:sticky lg:top-24">
          <ProductGallery
            images={product.images.map((i) => ({ id: i.id, url: i.url, alt: i.alt, isPrimary: i.isPrimary, sortOrder: i.sortOrder, createdAt: i.createdAt }))}
            videos={product.videos.map((v) => ({ id: v.id, provider: v.provider, videoId: v.videoId, url: v.url, title: v.title, sortOrder: v.sortOrder, createdAt: v.createdAt }))}
            productName={product.normalizedName}
          />
        </div>

        <div className="space-y-5">
          <div className="space-y-2">
            <CategoryPath
              linkLast
              className="text-xs"
              crumbs={categoryCrumbs.map((c) => ({ ...c, href: `/catalogo?category=${c.id}` }))}
            />
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {[product.brand?.name, customerCategoryName(product.category), product.series?.name ? `Serie ${product.series.name}` : null].filter(Boolean).join(" · ") || "Producto"}
            </p>
            <h1 className="heading-2 text-2xl leading-tight sm:text-3xl">{productTitle(product)}</h1>
            {productSubtitle(product) ? <p className="muted-text">{productSubtitle(product)}</p> : null}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {product.kind === "ACCESORIO" ? <Badge tone="warning">Accesorio</Badge> : null}
              {hasConfigurator({ isCustomizable: product.isCustomizable, optionCount: product._count.options }) ? <Badge tone="accent">Configurable</Badge> : null}
              {product.isCrestronHomeCompatible ? <Badge tone="primary">Crestron Home</Badge> : null}
              {product.modelNumber && product.modelNumber.trim().toLowerCase() !== productTitle(product).toLowerCase() ? (
                <span className="text-xs text-muted-foreground">Modelo: {product.modelNumber}</span>
              ) : null}
            </div>
          </div>

          {presentation ? null : isLogged ? (
            <Card className="border-primary/15 bg-gradient-to-br from-card to-primary/5">
              <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <Lock className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="font-semibold">Precio y disponibilidad para clientes</p>
                    <p className="text-sm text-muted-foreground">
                      Estás logueado: abrí este producto en tu portal para ver tu precio.
                    </p>
                  </div>
                </div>
                <Link
                  href={portalHref}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Ver en mi portal <ArrowRight className="h-4 w-4" />
                </Link>
              </CardContent>
            </Card>
          ) : (
            <ProductAccountCta />
          )}
        </div>
      </div>

      {product.longDescription ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-accent" />
              <CardTitle>Descripción técnica</CardTitle>
            </div>
            <div className="prose prose-sm max-w-none text-foreground">
              {product.longDescription.split("\n").map((line, i) => (
                <p key={i} className="my-2">
                  {line}
                </p>
              ))}
            </div>
            <ProductKeyFeatures features={product.keyFeatures} translated={Boolean(product.translatedAt)} />
          </CardContent>
        </Card>
      ) : null}

      <ProductRichInfo
        specifications={product.specifications ?? null}
        documents={canDownload ? product.documents ?? null : null}
        badges={product.badges ?? null}
        videoUrl={product.videoUrl ?? null}
        htmlContent={product.htmlContent ?? null}
        widthCm={product.widthCm != null ? Number(product.widthCm) : null}
        heightCm={product.heightCm != null ? Number(product.heightCm) : null}
        depthCm={product.depthCm != null ? Number(product.depthCm) : null}
        weight={product.weight != null ? Number(product.weight) : null}
        modelNumber={product.modelNumber ?? null}
        manufacturerItem={product.manufacturerItem ?? null}
        productLine={product.productLine ?? null}
        isCrestronHomeCompatible={product.isCrestronHomeCompatible}
      />

      <MoreFromSeries
        seriesName={product.series?.name ?? null}
        items={moreFromSeries}
        seeAllHref={`/catalogo?brand=${product.brandId}&line=${product.lineId}`}
        basePath="/catalogo"
        publicMode
        presentation={presentation}
      />

      {sections.map((section) => (
        <Card key={section.kind}>
          <CardContent className="space-y-4 p-6">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Package className="h-4 w-4 text-accent" />
                {section.title} ({section.items.length})
              </CardTitle>
              <p className="muted-text mt-1">{section.hint}</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {section.items.map((r) => (
                <Link
                  key={r.id}
                  href={`/catalogo/${r.accessoryProduct.id}`}
                  className="flex gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:border-accent/50"
                >
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white">
                    {r.accessoryProduct.images[0]?.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={optimizedImage(r.accessoryProduct.images[0].url, 256) ?? undefined} alt={r.accessoryProduct.normalizedName} className="h-full w-full object-contain" loading="lazy" />
                    ) : (
                      <Package className="h-5 w-5 text-muted-foreground" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[11px] uppercase tracking-wider text-muted-foreground">
                      {r.accessoryProduct.brand?.name ?? ""}
                    </span>
                    <span className="block text-sm font-medium leading-snug line-clamp-2">
                      {r.accessoryProduct.normalizedName}
                    </span>
                    {section.kind === "INCLUDED" && r.quantity && r.quantity > 1 ? (
                      <span className="text-xs text-muted-foreground">×{r.quantity}</span>
                    ) : null}
                  </span>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
      {presentation ? null : <AdminQuickEdit productId={product.id} />}
    </div>
  );
}
