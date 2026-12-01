const test = require("node:test");
const assert = require("node:assert/strict");
process.env.FRONTEND_URL = "https://web.test";
const {
  MATCHING_EMAIL_TEXTS,
  formatEmailValue,
  webUrl,
  buildLocalizedBody,
  getUnsubscribePageTexts,
} = require("../../src/utils/matchingEmail");
const {
  getContactLanguage,
  buildLanguageFilter,
} = require("../../src/utils/contactLanguage");

test("en español el formato de precios y superficies es el de siempre", () => {
  assert.equal(formatEmailValue(1250000, "sale"), "1 250 000 €");
  assert.equal(formatEmailValue(3500, "rent"), "3 500 €/mes");
  assert.equal(formatEmailValue(1234.5, "build"), "1.234,5 m<sup>2</sup>");
  assert.equal(formatEmailValue(0, "sale"), "Sin precio");
  assert.equal(formatEmailValue(null, "build"), "Sin datos");
});

test("en otros idiomas, formato y textos de cada idioma", () => {
  assert.equal(formatEmailValue(1250000, "sale", "en"), "€1,250,000");
  assert.equal(formatEmailValue(3500, "rent", "en"), "€3,500/month");
  assert.equal(formatEmailValue(1250000, "sale", "de"), "1.250.000 €");
  assert.equal(formatEmailValue(3500, "rent", "de"), "3.500 €/Monat");
  assert.match(formatEmailValue(3500, "rent", "fr"), /^3\s500 €\/mois$/u);
  assert.equal(formatEmailValue(1234.5, "build", "en"), "1,234.5 m<sup>2</sup>");
  assert.equal(formatEmailValue(0, "sale", "fr"), "Prix sur demande");
});

test("la web en el idioma del contacto: el español sin prefijo", () => {
  assert.equal(webUrl("/residencial/madrid", "es"), "https://web.test/residencial/madrid");
  assert.equal(webUrl("/residencial/madrid", "de"), "https://web.test/de/wohnen/madrid");
  assert.equal(
    webUrl("/patrimonio/madrid/inmuebles/centro/venta/edificio-en-sol", "en"),
    "https://web.test/en/commercial/madrid/properties/centro/sale/edificio-en-sol",
  );
});

test("los cuatro idiomas tienen los mismos textos", () => {
  const keys = (o) => Object.keys(o).sort().join();
  for (const lang of ["en", "fr", "de"]) {
    assert.equal(keys(MATCHING_EMAIL_TEXTS[lang]), keys(MATCHING_EMAIL_TEXTS.es));
    assert.equal(keys(MATCHING_EMAIL_TEXTS[lang].alt), keys(MATCHING_EMAIL_TEXTS.es.alt));
    assert.ok(getUnsubscribePageTexts(lang).heading);
  }
});

test("los textos del consultor se sustituyen por los del idioma si llegan", async () => {
  const body = {
    subject: "Asunto",
    messageP1: "Hola",
    ads: [{ _id: "a1", title: "Piso", adComment: "Comentario" }],
    textsByLang: { es: { subject: "Asunto revisado", ads: { a1: { adComment: "Comentario revisado" } } } },
  };
  const { body: out } = await buildLocalizedBody(body, "es");
  assert.equal(out.subject, "Asunto revisado");
  assert.equal(out.messageP1, "Hola");
  assert.equal(out.ads[0].adComment, "Comentario revisado");
  assert.equal(body.subject, "Asunto", "no modifica la petición original");
});

test("idioma del contacto y filtro por idioma", () => {
  assert.equal(getContactLanguage({}), "es");
  assert.equal(getContactLanguage({ language: "fr" }), "fr");
  assert.equal(getContactLanguage("xx"), "es");
  assert.deepEqual(buildLanguageFilter("de,en"), { language: { $in: ["de", "en"] } });
  assert.ok(buildLanguageFilter("es").$or, "español incluye los contactos sin idioma");
  assert.equal(buildLanguageFilter(""), null);
});

test("vista previa: traduce los textos del consultor manteniendo la forma", async () => {
  const { translateTexts } = require("../../src/controllers/matchingPreview.controller");
  const calls = [];
  const translator = async (texts, { lang, html }) => {
    calls.push({ texts, lang, html });
    return texts.map((t) => `[${lang}] ${t}`);
  };
  const out = await translateTexts(
    {
      subject: "Asunto",
      messageP1: "Hola",
      messageP2: "",
      ads: { a1: { adComment: "<b>Ojo</b> reformado", titleEdited: "Piso" } },
    },
    "de",
    translator,
  );
  assert.equal(out.subject, "[de] Asunto");
  assert.equal(out.messageP2, "", "lo vacío se queda vacío");
  assert.equal(out.ads.a1.titleEdited, "[de] Piso");
  assert.equal(out.ads.a1.adComment, "[de] <b>Ojo</b> reformado");
  assert.ok(calls.some((c) => c.html === true), "el texto con formato va en modo HTML");
});
