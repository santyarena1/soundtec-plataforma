"use client";

import Link from "next/link";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatUsd } from "@/lib/utils";
import { AddToDraftButton } from "../add-to-draft-button";
import { BundleAddAccessoryButton, useProductBundle } from "./product-bundle";
import { Package } from "lucide-react";
import { CUSTOMER_ORDERS_ENABLED } from "@/lib/customer-orders";

export interface CompatibleAccessoryItem {
  relationId: string;
  productId: string;
  name: string;
  shortDescription: string | null;
  imageUrl: string | null;
  stockStatus: string;
  stockQuantity: number | null;
  isRequired: boolean;
  finalPriceUsd: number;
  kind: "PRINCIPAL" | "ACCESORIO";
  accessoryRequiredWithPrimary: boolean;
  /** Cantidad incluida en la caja (solo relaciones INCLUDED). */
  quantity?: number | null;
}

export type RelationVariant =
  | "ACCESSORY"
  | "CROSS_SELL"
  | "ALSO_PURCHASED"
  | "INCLUDED"
  | "MODEL_VARIANT"
  | "RELATED"
  | "COMPATIBLE";

interface Props {
  parentProductName: string;
  items: CompatibleAccessoryItem[];
  /** Cambia el título y el copy según el tipo de relación. Default "ACCESSORY". */
  variant?: RelationVariant;
}

const VARIANT_LABELS: Record<RelationVariant, { title: string; subtitle: (parent: string) => string }> = {
  ACCESSORY: {
    title: "Accesorios compatibles",
    subtitle: (parent) =>
      CUSTOMER_ORDERS_ENABLED
        ? `Productos vinculados a ${parent} desde administración. Podés sumarlos a tu pedido o ver su ficha.`
        : `Productos vinculados a ${parent} desde administración. Abrí la ficha de cada uno para ver el detalle.`,
  },
  CROSS_SELL: {
    title: "Productos alternativos",
    subtitle: (parent) =>
      `Productos sugeridos como alternativa o complemento a ${parent}.`,
  },
  ALSO_PURCHASED: {
    title: "Otros clientes también compraron",
    subtitle: (parent) =>
      `Productos que clientes adquirieron junto a ${parent}.`,
  },
  INCLUDED: {
    title: "Incluido en la caja",
    subtitle: (parent) =>
      `Componentes que vienen incluidos con ${parent} según el fabricante. No hace falta cotizarlos aparte.`,
  },
  MODEL_VARIANT: {
    title: "Otros modelos de esta línea",
    subtitle: (parent) =>
      `Variantes del fabricante para ${parent} (mismo producto, distinta configuración o región).`,
  },
  RELATED: {
    title: "Productos relacionados",
    subtitle: (parent) =>
      `Productos que el fabricante recomienda junto a ${parent}.`,
  },
  COMPATIBLE: {
    title: "Compatible con",
    subtitle: (parent) =>
      `Productos de nuestro catálogo que la ficha del fabricante menciona como compatibles con ${parent}.${CUSTOMER_ORDERS_ENABLED ? " Podés sumarlos a tu pedido." : ""}`,
  },
};

export function CompatibleAccessoriesSection({ parentProductName, items, variant = "ACCESSORY" }: Props) {
  if (items.length === 0) return null;
  const labels = VARIANT_LABELS[variant];

  return (
    <Card>
      <CardContent className="space-y-4 p-6">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Package className="h-4 w-4 text-accent" />
            {labels.title} ({items.length})
          </CardTitle>
          <p className="muted-text mt-1">
            {labels.subtitle(parentProductName).split(parentProductName).map((chunk, i, arr) => (
              <span key={i}>
                {chunk}
                {i < arr.length - 1 ? <strong className="font-medium text-foreground">{parentProductName}</strong> : null}
              </span>
            ))}
          </p>
        </div>

        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((item) => (
            <article
              key={item.relationId}
              className="flex flex-col overflow-hidden rounded-lg border border-border bg-card transition-shadow hover:shadow-elevated"
            >
              <Link href={`/portal/products/${item.productId}`} className="block">
                <div className="aspect-[4/3] bg-white p-2">
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.imageUrl} alt={item.name} className="h-full w-full object-contain" loading="lazy" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      Sin imagen
                    </div>
                  )}
                </div>
              </Link>
              <div className="flex flex-1 flex-col gap-1.5 p-2.5">
                <Link
                  href={`/portal/products/${item.productId}`}
                  title={item.name}
                  className="line-clamp-2 text-xs font-semibold leading-snug hover:text-accent"
                >
                  {item.name}
                </Link>
                <div className="flex flex-wrap items-center gap-1">
                  {item.isRequired ? <Badge tone="warning">Obligatorio</Badge> : null}
                  {variant === "INCLUDED" ? (
                    <Badge tone="success">Incluido{item.quantity && item.quantity > 1 ? ` ×${item.quantity}` : ""}</Badge>
                  ) : null}
                  {item.kind === "ACCESORIO" ? <Badge tone="muted">Accesorio</Badge> : null}
                </div>
                <p className="mt-auto text-sm font-semibold">{item.finalPriceUsd > 0 ? formatUsd(item.finalPriceUsd) : "Consultá precio"}</p>
                <AccessoryAddButton item={item} variant={variant} />
              </div>
            </article>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Botón "agregar accesorio": si la sección está dentro de un ProductBundleProvider
 * (variant=ACCESSORY en la ficha del producto principal), usa el flujo de
 * staging local (BundleAddAccessoryButton). En cualquier otro caso —
 * cross-sells, also-purchased, o cuando el componente se reusa fuera de un
 * provider— cae al flujo directo de AddToDraftButton.
 */
function AccessoryAddButton({
  item,
  variant,
}: {
  item: CompatibleAccessoryItem;
  variant?: RelationVariant;
}) {
  const bundle = useProductBundle();
  if (bundle && variant === "ACCESSORY") {
    return (
      <BundleAddAccessoryButton
        productId={item.productId}
        productName={item.name}
        unitPriceUsd={item.finalPriceUsd}
        imageUrl={item.imageUrl}
        compact
      />
    );
  }
  return <AddToDraftButton productId={item.productId} productName={item.name} compact />;
}
