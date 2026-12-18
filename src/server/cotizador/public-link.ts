/**
 * Lectura del link público de una cotización (sin login): la cotización por
 * su token y la ficha de un producto cotizado. La ficha sale de una lista
 * cerrada de campos (PUBLIC_SHEET_SELECT): nada de precios de lista, costos,
 * proveedores ni stock.
 */
import { prisma } from "@/lib/prisma";
import { customerHiddenCategoryIds } from "@/lib/customer-hidden-categories";
import { GALLERY_IMAGE_ORDER } from "@/lib/product-media";
import { PUBLIC_SHEET_SELECT, toPublicSheet, type PublicSheet } from "@/lib/cotizador/public-view";
import { loadQuote, type LoadedQuote } from "./quotes";

const TOKEN = /^[A-Za-z0-9_-]{20,80}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isQuoteToken(token: string): boolean {
  return TOKEN.test(token);
}

/** La cotización del link, o null si el token no es válido, no existe o no tiene productos. */
export async function quoteByToken(token: string): Promise<LoadedQuote | null> {
  if (!isQuoteToken(token)) return null;
  const row = await prisma.cotizadorQuote.findUnique({ where: { shareToken: token }, select: { id: true } });
  const quote = row ? await loadQuote(row.id) : null;
  return quote && quote.items.length ? quote : null;
}

/** Ficha del producto, solo si está en esa cotización, activo y en un rubro que ven los clientes. */
export async function publicSheetFor(quote: LoadedQuote, productId: string): Promise<PublicSheet | null> {
  if (!ID.test(productId) || !quote.items.some((i) => i.productId === productId)) return null;
  const product = await prisma.product.findFirst({
    where: { id: productId, isActive: true },
    select: {
      ...PUBLIC_SHEET_SELECT,
      brand: { select: { name: true } },
      category: { select: { name: true } },
      images: { orderBy: GALLERY_IMAGE_ORDER, select: { url: true, alt: true }, take: 30 },
    },
  });
  if (!product) return null;
  if (product.categoryId && (await customerHiddenCategoryIds()).includes(product.categoryId)) return null;
  return toPublicSheet(product);
}
