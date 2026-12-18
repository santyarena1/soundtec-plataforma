import type { Metadata } from "next";
import { PublicNavbar } from "@/components/layout/public-navbar";
import { PublicFooter } from "@/components/layout/public-footer";
import { SOUNDTEC_SALES_EMAIL } from "@/lib/company-contact";
import { TERMS_UPDATED_LABEL, TERMS_VERSION } from "@/lib/terms";

export const metadata: Metadata = { title: "Términos y condiciones" };

const SECTIONS: Array<{ title: string; paragraphs: string[] }> = [
  {
    title: "1. Alcance",
    paragraphs: [
      "Estos términos regulan el uso del PORTAL DE CLIENTES DE SOUNDTEC (www.soundtecportal.com.ar) y de toda la información que se publica en él. Al solicitar una cuenta, activarla o usar el portal, el usuario y la empresa a la que representa aceptan estas condiciones.",
    ],
  },
  {
    title: "2. Información de referencia, no contractual",
    paragraphs: [
      "Las imágenes, fichas técnicas, descripciones, especificaciones, precios, condiciones, stock y disponibilidad que se muestran en el portal son de carácter informativo y de referencia. No constituyen una oferta ni tienen valor contractual, y pueden cambiar sin previo aviso.",
      "Las imágenes son ilustrativas y pueden no coincidir exactamente con el producto entregado. Las especificaciones provienen de los fabricantes y pueden ser modificadas por ellos.",
      "Los precios publicados son de lista, en dólares estadounidenses y sin impuestos, salvo que se indique otra cosa. Un precio, una condición o una disponibilidad solo quedan firmes cuando SOUNDTEC emite una cotización formal, dentro de su plazo de validez y sujeta a disponibilidad al momento de confirmar el pedido.",
    ],
  },
  {
    title: "3. Acceso personal y confidencialidad",
    paragraphs: [
      "El acceso al portal es personal, intransferible y exclusivo para la relación comercial de la empresa del usuario con SOUNDTEC. Cada integrante del equipo comercial puede solicitar su propio usuario.",
      "No está permitido compartir usuarios ni contraseñas, ni brindar acceso al portal a terceros.",
      "La información del portal (precios, condiciones comerciales, descuentos, stock, cotizaciones y cualquier otro contenido) es confidencial. No puede compartirse, total ni parcialmente, con personas ajenas a la empresa del usuario o que no estén expresamente autorizadas por SOUNDTEC, ni reproducirse o publicarse por ningún medio.",
    ],
  },
  {
    title: "4. Baja del acceso",
    paragraphs: [
      "SOUNDTEC puede suspender o dar de baja el acceso de un usuario o de una empresa, sin previo aviso, ante el incumplimiento de estas condiciones, el uso indebido del portal o cuando lo considere necesario para proteger su información comercial.",
    ],
  },
  {
    title: "5. Marcas y contenidos",
    paragraphs: [
      "Las marcas, logos, imágenes y documentación de los productos pertenecen a sus respectivos titulares. Los contenidos propios del portal pertenecen a SOUNDTEC. No se autoriza su uso fuera de la relación comercial con SOUNDTEC.",
    ],
  },
  {
    title: "6. Datos personales",
    paragraphs: [
      `SOUNDTEC usa los datos que el usuario carga en el portal solo para gestionar su cuenta y la relación comercial, de acuerdo con la Ley 25.326 de Protección de Datos Personales. El usuario puede pedir el acceso, la rectificación o la baja de sus datos escribiendo a ${SOUNDTEC_SALES_EMAIL}.`,
    ],
  },
  {
    title: "7. Cambios en estos términos",
    paragraphs: [
      "SOUNDTEC puede actualizar estos términos. La versión vigente es la publicada en esta página, con su fecha de actualización. Si un cambio es importante, se le puede pedir al usuario que los vuelva a aceptar al ingresar.",
    ],
  },
];

export default function TerminosPage() {
  return (
    <>
      <PublicNavbar />
      <main className="container-page py-10 sm:py-14">
        <article className="mx-auto max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">PORTAL SOUNDTEC</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Términos y condiciones</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Última actualización: {TERMS_UPDATED_LABEL} · Versión {TERMS_VERSION}
          </p>
          <div className="mt-8 space-y-8">
            {SECTIONS.map((section) => (
              <section key={section.title}>
                <h2 className="text-lg font-semibold tracking-tight">{section.title}</h2>
                <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-foreground/85">
                  {section.paragraphs.map((paragraph) => (
                    <p key={paragraph.slice(0, 40)}>{paragraph}</p>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <p className="mt-10 rounded-md border border-border bg-secondary/40 p-4 text-sm text-muted-foreground">
            ¿Dudas sobre estos términos? Escribinos a{" "}
            <a href={`mailto:${SOUNDTEC_SALES_EMAIL}`} className="font-semibold text-primary">
              {SOUNDTEC_SALES_EMAIL}
            </a>{" "}
            o llamanos al +54 11 4586-0400.
          </p>
        </article>
      </main>
      <PublicFooter />
    </>
  );
}
