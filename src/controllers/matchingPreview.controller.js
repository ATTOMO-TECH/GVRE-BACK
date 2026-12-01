// Traducción, para la vista previa del CRM, de los textos que escribe el
// consultor en un email de matching (asunto, párrafos, comentarios de cada
// anuncio). No envía ni guarda nada: el consultor revisa y corrige cada idioma
// en el CRM y después envía con `textsByLang`.
//
// POST /mails/preview-translations
//   { texts: { subject, messageP1…, ads: { <adId>: { adComment, … } } },
//     langs: ["en", "de"] }
// → { results: { en: { ok: true, texts: {…misma forma…} },
//                de: { ok: false, error: "Se ha agotado la cuota de DeepL." } } }

const { TRANSLATION_LANGS } = require("../i18n");
const deepl = require("../i18n/machineTranslation/deepl");
const { MESSAGE_FIELDS, AD_TEXT_FIELDS } = require("../utils/matchingEmail");

const HTML_PATTERN = /<[a-z][^>]*>/i;
const isText = (value) => typeof value === "string" && value.trim() !== "";

// Lista plana de textos a traducir, con dónde va cada uno
const collect = (texts) => {
  const items = [];
  MESSAGE_FIELDS.forEach((field) => {
    if (isText(texts?.[field])) items.push({ path: [field], text: texts[field] });
  });
  Object.entries(texts?.ads || {}).forEach(([adId, adTexts]) => {
    AD_TEXT_FIELDS.forEach((field) => {
      if (isText(adTexts?.[field])) {
        items.push({ path: ["ads", adId, field], text: adTexts[field] });
      }
    });
  });
  return items;
};

const setIn = (target, path, value) => {
  let node = target;
  path.slice(0, -1).forEach((key) => {
    node[key] = node[key] || {};
    node = node[key];
  });
  node[path[path.length - 1]] = value;
};

const translateTexts = async (texts, lang, translator) => {
  const items = collect(texts);
  // Se devuelven también los campos vacíos, para que el CRM tenga la forma completa
  const out = JSON.parse(JSON.stringify(texts || {}));
  for (const html of [false, true]) {
    const group = items.filter((item) => HTML_PATTERN.test(item.text) === html);
    if (group.length === 0) continue;
    const results = await translator(group.map((item) => item.text), { lang, html });
    group.forEach((item, i) => setIn(out, item.path, results[i] ?? ""));
  }
  return out;
};

const previewMatchingTranslations = async (req, res, next) => {
  try {
    const { texts = {}, langs = [] } = req.body || {};
    const wanted = [...new Set(langs)].filter((lang) => TRANSLATION_LANGS.includes(lang));

    const results = {};
    await Promise.all(
      wanted.map(async (lang) => {
        if (!deepl.isConfigured()) {
          results[lang] = {
            ok: false,
            error: "La traducción automática no está configurada (falta la clave de DeepL).",
          };
          return;
        }
        try {
          results[lang] = { ok: true, texts: await translateTexts(texts, lang, deepl.translate) };
        } catch (error) {
          results[lang] = {
            ok: false,
            error: error?.message || "DeepL no ha podido traducir el texto.",
          };
        }
      }),
    );

    return res.status(200).json({ results });
  } catch (err) {
    return next(err);
  }
};

module.exports = { previewMatchingTranslations, translateTexts };
