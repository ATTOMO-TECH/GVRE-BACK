const test = require("node:test");
const assert = require("node:assert/strict");
const {
  collectDesignTexts,
  translateCampaign,
  getCampaignVersion,
  hashCampaignSource,
  CAMPAIGN_FOOTER,
} = require("../../src/utils/campaignTranslation");

// Diseño con la forma de react-email-editor (Unlayer)
const design = {
  body: {
    rows: [
      {
        columns: [
          {
            contents: [
              { type: "text", values: { text: "<p>Hola <b>mundo</b></p>", color: "#000" } },
              { type: "button", values: { text: "Ver inmuebles", href: { values: { href: "https://gvre.es" } } } },
              { type: "image", values: { src: { url: "https://x/y.png" }, altText: "" } },
              { type: "text", values: { text: "<p>&nbsp;</p>" } },
            ],
          },
        ],
        values: { backgroundColor: "#fff" },
      },
    ],
    values: { fontFamily: { label: "Arial" } },
  },
};

const fakeTranslator = async (texts, { lang }) => texts.map((t) => `[${lang}]${t}`);

test("solo se traducen los textos visibles del diseño", () => {
  const texts = collectDesignTexts(design).map((t) => t.text);
  assert.deepEqual(texts, ["<p>Hola <b>mundo</b></p>", "Ver inmuebles"]);
});

test("traduce asunto, HTML y diseño sin tocar el original", async () => {
  const campaign = { title: "Novedades", htmlBody: "<html><body><p>Hola</p></body></html>", design };
  const v = await translateCampaign(campaign, "en", fakeTranslator);
  assert.equal(v.subject, "[en]Novedades");
  assert.equal(v.htmlBody, "[en]<html><body><p>Hola</p></body></html>");
  assert.equal(v.design.body.rows[0].columns[0].contents[1].values.text, "[en]Ver inmuebles");
  assert.equal(v.design.body.rows[0].columns[0].contents[0].values.color, "#000");
  assert.equal(design.body.rows[0].columns[0].contents[1].values.text, "Ver inmuebles", "el original no cambia");
});

test("versión por idioma y reserva al español", () => {
  const campaign = { translations: { en: { htmlBody: "<p>Hi</p>" }, fr: { error: "cuota" } } };
  assert.equal(getCampaignVersion(campaign, "en").htmlBody, "<p>Hi</p>");
  assert.equal(getCampaignVersion(campaign, "fr"), null, "sin HTML no hay versión");
  assert.equal(getCampaignVersion(campaign, "es"), null);
});

test("la huella cambia si cambia el español", () => {
  assert.notEqual(hashCampaignSource({ title: "A", htmlBody: "x" }), hashCampaignSource({ title: "A", htmlBody: "y" }));
  for (const lang of ["en", "fr", "de"]) {
    assert.match(CAMPAIGN_FOOTER[lang].unsubscribe("LINK"), /LINK/);
  }
});
