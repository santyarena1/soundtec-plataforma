import { Lock } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { PORTAL_FEATURE_DISABLED_MESSAGE } from "@/server/portal-access";

/** Pantalla del portal para una función que la cuenta del cliente no tiene habilitada. */
export function FeatureUnavailable({ title }: { title: string }) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} />
      <EmptyState
        icon={<Lock className="h-5 w-5" />}
        title="No está habilitado para tu cuenta"
        description={PORTAL_FEATURE_DISABLED_MESSAGE}
        action={<ButtonLink href="/portal/products">Ir al catálogo</ButtonLink>}
      />
    </div>
  );
}
