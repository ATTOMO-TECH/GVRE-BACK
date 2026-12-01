// Campañas en varios idiomas.
//
// La campaña se crea en español (title, htmlBody, design). Al guardarla, se
// generan con DeepL sus versiones en los demás idiomas y se guardan en
//   translations.<idioma> = { subject, htmlBody, design, status, sourceHash, updatedAt, error }
//   status: "auto" (traducida, sin revisar) | "manual" (editada en el CRM)
// Una versión manual nunca se sobrescribe sola; solo con "Volver a traducir".
// Al enviar, cada contacto recibe la versión de su idioma (o la española si
// no existe).

const crypto = require("crypto");
const mongoose = require("mongoose");
const { TRANSLATION_LANGS } = require("../i18n");
const deepl = require("../i18n/machineTranslation/deepl");

const STATUS = Object.freeze({ AUTO: "auto", MANUAL: "manual" });
const HAS_LETTERS = /\p{L}/u;
// Claves del diseño de Unlayer (react-email-editor) que contienen texto visible
const DESIGN_TEXT_KEYS = new Set(["text", "html"]);

const isAutoTranslationEnabled = () =>
  process.env.AUTO_TRANSLATION !== "false" && deepl.isConfigured();

const hashCampaignSource = (campaign) =>
  crypto
    .createHash("sha1")
    .update(JSON.stringify([campaign.title || "", campaign.htmlBody || ""]))
    .digest("hex")
    .slice(0, 16);

// Rutas de los textos visibles dentro del diseño (sin tocar el resto)
const collectDesignTexts = (design) => {
  const found = [];
  const walk = (node, path) => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => walk(child, [...path, i]));
    } else if (node && typeof node === "object") {
      Object.entries(node).forEach(([key, value]) => {
        if (
          DESIGN_TEXT_KEYS.has(key) &&
          typeof value === "string" &&
          HAS_LETTERS.test(value.replace(/<[^>]*>/g, "").replace(/&[a-z#0-9]+;/gi, ""))
        ) {
          found.push({ path: [...path, key], text: value });
        } else if (value && typeof value === "object") {
          walk(value, [...path, key]);
        }
      });
    }
  };
  walk(design, []);
  return found;
};

const setAtPath = (target, path, value) => {
  let node = target;
  path.slice(0, -1).forEach((key) => {
    node = node[key];
  });
  node[path[path.length - 1]] = value;
};

// Traduce una campaña (asunto, HTML y diseño) a `lang`
const translateCampaign = async (campaign, lang, translator = deepl.translate) => {
  const [subject] = campaign.title
    ? await translator([campaign.title], { lang, html: false })
    : [""];
  const [htmlBody] = await translator([campaign.htmlBody || ""], { lang, html: true });

  let design = campaign.design ? JSON.parse(JSON.stringify(campaign.design)) : undefined;
  if (design) {
    const texts = collectDesignTexts(design);
    if (texts.length > 0) {
      const results = await translator(texts.map((t) => t.text), { lang, html: true });
      texts.forEach((t, i) => setAtPath(design, t.path, results[i] ?? t.text));
    }
  }
  return { subject, htmlBody, design };
};

const getModel = () => mongoose.model("marketingCampaign");

// Genera o actualiza las versiones que lo necesiten:
//   - no existe, o es automática y el español ha cambiado → se traduce
//   - es manual → no se toca (salvo `force`)
// `langs` y `force` los usa el botón "Volver a traducir" del CRM.
// Guarda con `collection.updateOne` para no cambiar la fecha de la campaña.
const translateCampaignVersions = async (
  campaignId,
  { langs = TRANSLATION_LANGS, force = false, translator } = {},
) => {
  const Model = getModel();
  const campaign = await Model.findById(campaignId).lean();
  if (!campaign || !campaign.htmlBody) return { campaign, results: {} };

  const sourceHash = hashCampaignSource(campaign);
  const results = {};

  for (const lang of langs.filter((l) => TRANSLATION_LANGS.includes(l))) {
    const current = campaign.translations?.[lang];
    const upToDate = current?.htmlBody && current.sourceHash === sourceHash;
    if (!force && (current?.status === STATUS.MANUAL || (upToDate && current?.status === STATUS.AUTO))) {
      results[lang] = { ok: true, skipped: true };
      continue;
    }
    try {
      const version = await translateCampaign(campaign, lang, translator);
      await Model.collection.updateOne(
        { _id: campaign._id },
        {
          $set: {
            [`translations.${lang}`]: {
              ...version,
              status: STATUS.AUTO,
              sourceHash,
              updatedAt: new Date(),
              error: null,
            },
          },
        },
      );
      results[lang] = { ok: true };
    } catch (error) {
      // Se conserva la versión anterior (si la había) y se anota el error
      await Model.collection.updateOne(
        { _id: campaign._id },
        {
          $set: {
            [`translations.${lang}.error`]: error?.message || "Error de DeepL",
            [`translations.${lang}.errorAt`]: new Date(),
          },
        },
      );
      results[lang] = { ok: false, error: error?.message || "Error de DeepL" };
    }
  }

  return { campaign: await Model.findById(campaignId).lean(), results };
};

// Tras guardar la campaña en español: en segundo plano, sin bloquear el guardado
const scheduleCampaignTranslation = (campaignId) => {
  if (!campaignId || !isAutoTranslationEnabled()) return;
  setImmediate(() => {
    translateCampaignVersions(campaignId).catch((error) =>
      console.error(`⚠️ Traducción de la campaña ${campaignId}:`, error.message),
    );
  });
};

// Versión que recibe un contacto de `lang` (null si no hay: se usa el español)
const getCampaignVersion = (campaign, lang) => {
  const version = campaign?.translations?.[lang];
  return version?.htmlBody ? version : null;
};

// Pie de baja de las campañas por idioma (el español es el de siempre)
const CAMPAIGN_FOOTER = {
  en: {
    reason: "You are receiving this email because you are subscribed to GV Real Estate communications.",
    unsubscribe: (link) =>
      `If you no longer wish to receive this information, you can <a href="${link}" style="color: #666666; text-decoration: underline;">unsubscribe securely here</a>.`,
  },
  fr: {
    reason: "Vous recevez cet e-mail car vous êtes abonné(e) aux communications de GV Real Estate.",
    unsubscribe: (link) =>
      `Si vous ne souhaitez plus recevoir ces informations, vous pouvez <a href="${link}" style="color: #666666; text-decoration: underline;">vous désabonner en toute sécurité ici</a>.`,
  },
  de: {
    reason: "Sie erhalten diese E-Mail, weil Sie die Mitteilungen von GV Real Estate abonniert haben.",
    unsubscribe: (link) =>
      `Wenn Sie diese Informationen nicht mehr erhalten möchten, können Sie <a href="${link}" style="color: #666666; text-decoration: underline;">sich hier sicher abmelden</a>.`,
  },
};

module.exports = {
  CAMPAIGN_TRANSLATION_STATUS: STATUS,
  CAMPAIGN_FOOTER,
  collectDesignTexts,
  translateCampaign,
  translateCampaignVersions,
  scheduleCampaignTranslation,
  getCampaignVersion,
  hashCampaignSource,
  isAutoTranslationEnabled,
};
