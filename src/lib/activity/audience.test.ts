import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  TRACKING_COMPLETE_SINCE,
  VIEWS_MAX_PER_HOUR,
  VIEW_DEDUPE_MS,
  activityHref,
  audienceOf,
  classifyAudience,
  isAssistantFiller,
  isAutomatedUserAgent,
  isPartialPeriod,
  isQaEmail,
  parseAudienceFilter,
  shouldCountView,
} from "./audience";
import { normalizeSearchQuery } from "../catalog-search-log";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

describe("normalización de términos para el ranking", () => {
  it("minúsculas, sin tildes, sin espacios de más: «Cámara  PTZ » y «camara ptz» son el mismo término", () => {
    assert.equal(normalizeSearchQuery("Cámara  PTZ "), "camara ptz");
    assert.equal(normalizeSearchQuery("  CÁMARA ptz"), normalizeSearchQuery("camara ptz"));
    assert.equal(normalizeSearchQuery("Parlante\tde   techo"), "parlante de techo");
  });

  it("las consultas de charla a Soundtec AI no cuentan como búsqueda", () => {
    assert.equal(isAssistantFiller(normalizeSearchQuery("Mostrame más")!), true);
    assert.equal(isAssistantFiller(normalizeSearchQuery("Todas")!), true);
    assert.equal(isAssistantFiller(normalizeSearchQuery("¡Gracias!")!), true);
    assert.equal(isAssistantFiller(normalizeSearchQuery("cámaras PTZ para sala de reuniones")!), false);
    assert.equal(isAssistantFiller(normalizeSearchQuery("mikra 4")!), false);
  });
});

describe("deduplicación de vistas de ficha", () => {
  const at = (min: number) => new Date(Date.UTC(2026, 11, 18, 12, min));

  it("primera vista de esa persona a esa ficha: cuenta", () => {
    assert.equal(shouldCountView(null, at(0)), true);
  });

  it("misma persona y misma ficha dentro de 30 minutos: una sola vista", () => {
    assert.equal(shouldCountView(at(0), at(10)), false);
    assert.equal(shouldCountView(at(0), at(29)), false);
  });

  it("pasados 30 minutos vuelve a contar", () => {
    assert.equal(VIEW_DEDUPE_MS, 30 * 60_000);
    assert.equal(shouldCountView(at(0), at(30)), true);
    assert.equal(shouldCountView(at(0), at(45)), true);
  });

  it("más de 120 fichas en una hora es un script: deja de contar", () => {
    assert.equal(shouldCountView(null, at(0), VIEWS_MAX_PER_HOUR - 1), true);
    assert.equal(shouldCountView(null, at(0), VIEWS_MAX_PER_HOUR), false);
  });
});

describe("quién cuenta", () => {
  it("cliente, equipo y visitante", () => {
    assert.equal(classifyAudience({ role: "CLIENT", email: "compras@estudio.com.ar" }), "client");
    assert.equal(classifyAudience({ role: "STAFF", email: "ventas@soundtec.com.ar" }), "staff");
    assert.equal(classifyAudience({ role: "ADMIN", email: "admin@soundtec.com.ar" }), "staff");
    assert.equal(classifyAudience({ role: "SUPER_ADMIN", email: "dueno@soundtec.com.ar" }), "staff");
    assert.equal(classifyAudience({ role: null }), "visitor");
  });

  it("modo catálogo (vendedor mostrando el catálogo): cuenta como visitante", () => {
    assert.equal(classifyAudience({ role: "STAFF", email: "ventas@soundtec.com.ar", catalogMode: true }), "visitor");
  });

  it("usuarios de prueba (E2E / QA) no se registran", () => {
    assert.equal(classifyAudience({ role: "ADMIN", email: "qa-admin@soundtec.test" }), null);
    assert.equal(classifyAudience({ role: "STAFF", email: "qa-vendedor@soundtec.test" }), null);
    assert.equal(classifyAudience({ role: "CLIENT", email: "laura@qa.com", qaEmails: ["laura@qa.com"] }), null);
    assert.equal(isQaEmail("compras@estudio.com.ar"), false);
    assert.equal(isQaEmail(null), false);
  });

  it("bots, vistas previas de links y navegadores automatizados no cuentan", () => {
    for (const ua of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "WhatsApp/2.23.20.0",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
      "Mozilla/5.0 (compatible; ClaudeBot/1.0)",
      "python-requests/2.32.3",
      "curl/8.7.1",
      "",
      null,
    ]) {
      assert.equal(isAutomatedUserAgent(ua), true, String(ua));
    }
  });

  it("navegadores de verdad sí cuentan", () => {
    assert.equal(isAutomatedUserAgent(CHROME), false);
    assert.equal(isAutomatedUserAgent(IPHONE), false);
  });
});

describe("filtro por tipo de persona en los rankings", () => {
  it("lee ?quien= y lo desconocido es «todos»", () => {
    assert.equal(parseAudienceFilter(undefined), "todos");
    assert.equal(parseAudienceFilter("clientes"), "clientes");
    assert.equal(parseAudienceFilter("equipo"), "equipo");
    assert.equal(parseAudienceFilter("visitantes"), "visitantes");
    assert.equal(parseAudienceFilter(["clientes", "equipo"]), "clientes");
    assert.equal(parseAudienceFilter("admins"), "todos");
  });

  it("cada filtro corresponde a una audiencia guardada (todos = sin filtro)", () => {
    assert.equal(audienceOf("todos"), null);
    assert.equal(audienceOf("clientes"), "client");
    assert.equal(audienceOf("equipo"), "staff");
    assert.equal(audienceOf("visitantes"), "visitor");
  });

  it("los links conservan período y filtro, sin ensuciar la URL con lo de entrada", () => {
    assert.equal(activityHref("/admin", { kind: "7" }, "todos"), "/admin");
    assert.equal(activityHref("/admin", { kind: "30" }, "clientes", "interes"), "/admin?periodo=30&quien=clientes#interes");
    assert.equal(
      activityHref("/admin/reportes", { kind: "custom", fromInput: "2026-12-01", toInput: "2026-12-15" }, "equipo"),
      "/admin/reportes?periodo=custom&desde=2026-12-01&hasta=2026-12-15&quien=equipo"
    );
  });

  it("avisa «datos completos desde» solo si el período empieza antes del registro completo", () => {
    assert.equal(isPartialPeriod(new Date(TRACKING_COMPLETE_SINCE.getTime() - 1)), true);
    assert.equal(isPartialPeriod(TRACKING_COMPLETE_SINCE), false);
    assert.equal(isPartialPeriod(new Date(TRACKING_COMPLETE_SINCE.getTime() + 86_400_000)), false);
  });
});
