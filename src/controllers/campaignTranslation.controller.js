// Versiones de las campañas en otros idiomas (ver utils/campaignTranslation.js)
const mongoose = require("mongoose");
const MarketingCampaign = require("../models/marketingCampaing.model");
const Contact = require("../models/contact.model");
const { TRANSLATION_LANGS } = require("../i18n");
const deepl = require("../i18n/machineTranslation/deepl");
const {
  CAMPAIGN_TRANSLATION_STATUS,
  translateCampaignVersions,
  hashCampaignSource,
} = require("../utils/campaignTranslation");
const { getContactLanguage } = require("../utils/contactLanguage");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(String(id || ""));

// GET /marketingCampaigns/translations/:idCampaign
// Campaña con todas sus versiones (diseños incluidos), para el editor de idiomas
const campaignTranslationsGet = async (req, res, next) => {
  try {
    const { idCampaign } = req.params;
    if (!isValidId(idCampaign)) return res.status(400).json({ message: "Campaña no válida." });
    const campaign = await MarketingCampaign.findById(idCampaign).select("-contactList").lean();
    if (!campaign) return res.status(404).json({ message: "Campaña no encontrada." });
    return res.status(200).json({
      campaign,
      sourceHash: hashCampaignSource(campaign),
      languages: TRANSLATION_LANGS,
      canTranslate: deepl.isConfigured(),
    });
  } catch (err) {
    return next(err);
  }
};

// POST /marketingCampaigns/translations/:idCampaign/translate  { langs, force }
// "Volver a traducir desde español" (sustituye también las versiones manuales
// si `force`; el CRM pide confirmación antes)
const campaignTranslationsTranslate = async (req, res, next) => {
  try {
    const { idCampaign } = req.params;
    if (!isValidId(idCampaign)) return res.status(400).json({ message: "Campaña no válida." });
    if (!deepl.isConfigured()) {
      return res
        .status(503)
        .json({ message: "La traducción automática no está configurada (falta la clave de DeepL)." });
    }
    const langs = Array.isArray(req.body?.langs) ? req.body.langs : TRANSLATION_LANGS;
    const { campaign, results } = await translateCampaignVersions(idCampaign, {
      langs,
      force: req.body?.force === true,
    });
    if (!campaign) return res.status(404).json({ message: "Campaña no encontrada." });
    return res.status(200).json({ campaign, results, sourceHash: hashCampaignSource(campaign) });
  } catch (err) {
    return next(err);
  }
};

// PUT /marketingCampaigns/translations/:idCampaign/:lang  { subject, htmlBody, design }
// Guarda la versión editada a mano en el CRM (queda como manual)
const campaignTranslationSave = async (req, res, next) => {
  try {
    const { idCampaign, lang } = req.params;
    if (!isValidId(idCampaign)) return res.status(400).json({ message: "Campaña no válida." });
    if (!TRANSLATION_LANGS.includes(lang)) return res.status(400).json({ message: "Idioma no válido." });
    const { subject, htmlBody, design } = req.body || {};
    if (!htmlBody) return res.status(400).json({ message: "El diseño está vacío." });

    const campaign = await MarketingCampaign.findById(idCampaign).lean();
    if (!campaign) return res.status(404).json({ message: "Campaña no encontrada." });

    await MarketingCampaign.collection.updateOne(
      { _id: campaign._id },
      {
        $set: {
          [`translations.${lang}`]: {
            subject: subject || campaign.translations?.[lang]?.subject || campaign.title,
            htmlBody,
            design,
            status: CAMPAIGN_TRANSLATION_STATUS.MANUAL,
            sourceHash: hashCampaignSource(campaign),
            updatedAt: new Date(),
            error: null,
          },
        },
      },
    );
    const updated = await MarketingCampaign.findById(idCampaign).select("-contactList").lean();
    return res.status(200).json({ campaign: updated, sourceHash: hashCampaignSource(updated) });
  } catch (err) {
    return next(err);
  }
};

// POST /marketingCampaigns/recipientLanguages  { contacts: [ids] }
// Cuántos de los contactos seleccionados son de cada idioma (popup de envío)
const campaignRecipientLanguages = async (req, res, next) => {
  try {
    const ids = (req.body?.contacts || [])
      .map((c) => String(c?._id || c))
      .filter(isValidId);
    const contacts = await Contact.find({ _id: { $in: ids } }).select("language").lean();
    const counts = {};
    contacts.forEach((c) => {
      const lang = getContactLanguage(c);
      counts[lang] = (counts[lang] || 0) + 1;
    });
    return res.status(200).json({ counts });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  campaignTranslationsGet,
  campaignTranslationsTranslate,
  campaignTranslationSave,
  campaignRecipientLanguages,
};
