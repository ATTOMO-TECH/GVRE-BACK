// Emails de matching (anuncios a contactos) en el idioma de cada contacto.
//
// - Textos fijos de la plantilla por idioma (botón, etiquetas, pie de baja…).
// - Precios y superficies con el formato de cada idioma.
// - Enlaces a la web en ese idioma (/en, /fr, /de; el español sin prefijo).
// - Título y descripción del anuncio con sus traducciones guardadas.
// - Textos que escribe el consultor (asunto, párrafos, comentarios del
//   anuncio): llegan ya traducidos desde el CRM en `textsByLang[idioma]`
//   (la vista previa con DeepL). Si no llegan, se usa lo que escribió.

const mongoose = require("mongoose");
const { DEFAULT_LANG, ENTITIES, localizeDocument } = require("../i18n");
const { getPropertyUrl } = require("./utils");
const { localizeWebPath } = require("./localizedWebPaths");

const TEXTS = {
  es: {
    noData: "Sin datos",
    maxValue: "Valor máx.",
    noPrice: "Sin precio",
    perMonth: "€/mes",
    ref: "ref",
    viewOnWeb: "Ver en web",
    alt: {
      adImage: "Imagen de anuncio",
      plot: "Superficie parcela",
      built: "Superficie construida",
      pool: "Piscinas exteriores",
      baths: "Baños",
      beds: "Habitaciones",
    },
    // En español se mantiene el pie de siempre (estaba en inglés)
    unsubscribeQuestion: "Don't want to receive this type of email?",
    unsubscribe: "Unsubscribe",
  },
  en: {
    noData: "No data",
    maxValue: "Max. value",
    noPrice: "Price on request",
    perMonth: "€/month",
    ref: "ref",
    viewOnWeb: "View online",
    alt: {
      adImage: "Property image",
      plot: "Plot area",
      built: "Built area",
      pool: "Outdoor pools",
      baths: "Bathrooms",
      beds: "Bedrooms",
    },
    unsubscribeQuestion: "Don't want to receive this type of email?",
    unsubscribe: "Unsubscribe",
  },
  fr: {
    noData: "Non renseigné",
    maxValue: "Valeur max.",
    noPrice: "Prix sur demande",
    perMonth: "€/mois",
    ref: "réf.",
    viewOnWeb: "Voir sur le site",
    alt: {
      adImage: "Photo du bien",
      plot: "Surface du terrain",
      built: "Surface construite",
      pool: "Piscines extérieures",
      baths: "Salles de bains",
      beds: "Chambres",
    },
    unsubscribeQuestion: "Vous ne souhaitez plus recevoir ce type d’e-mails ?",
    unsubscribe: "Se désabonner",
  },
  de: {
    noData: "Keine Angabe",
    maxValue: "Max. Wert",
    noPrice: "Preis auf Anfrage",
    perMonth: "€/Monat",
    ref: "Ref.",
    viewOnWeb: "Im Web ansehen",
    alt: {
      adImage: "Bild der Immobilie",
      plot: "Grundstücksfläche",
      built: "Bebaute Fläche",
      pool: "Außenpools",
      baths: "Badezimmer",
      beds: "Schlafzimmer",
    },
    unsubscribeQuestion: "Sie möchten diese E-Mails nicht mehr erhalten?",
    unsubscribe: "Abmelden",
  },
};

const getMatchingEmailTexts = (lang) => TEXTS[lang] || TEXTS[DEFAULT_LANG];

// Página que ve el contacto al darse de baja, en su idioma
const UNSUBSCRIBE_PAGE = {
  es: { title: "Unsubscribe", heading: "Has sido dado de baja correctamente", text: "No recibirás más comunicaciones de este tipo." },
  en: { title: "Unsubscribe", heading: "You have been unsubscribed", text: "You will no longer receive this type of communication." },
  fr: { title: "Désabonnement", heading: "Votre désabonnement a bien été pris en compte", text: "Vous ne recevrez plus ce type de communications." },
  de: { title: "Abmeldung", heading: "Sie wurden erfolgreich abgemeldet", text: "Sie erhalten keine Mitteilungen dieser Art mehr." },
};
const getUnsubscribePageTexts = (lang) =>
  UNSUBSCRIBE_PAGE[lang] || UNSUBSCRIBE_PAGE[DEFAULT_LANG];

const INTL_LOCALES = { en: "en-GB", fr: "fr-FR", de: "de-DE" };

// Precio o superficie con el formato de cada idioma. En español se mantiene
// exactamente el formato de siempre.
const formatEmailValue = (value, ref, lang = DEFAULT_LANG) => {
  const T = getMatchingEmailTexts(lang);
  if (value === undefined || value === null) return T.noData;

  const isPrice = ref === "sale" || ref === "rent";
  if (value === 999999999) return T.maxValue;
  if (value === 0) return isPrice ? T.noPrice : T.noData;

  const locale = INTL_LOCALES[lang];

  if (isPrice) {
    const rounded = Math.round(Number(value));
    const unit = ref === "sale" ? "€" : T.perMonth;
    if (!locale) {
      const formattedNum = rounded
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
      return `${formattedNum} ${unit}`;
    }
    const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(rounded);
    if (lang === "en") return ref === "sale" ? `€${num}` : `€${num}/month`;
    return `${num} ${unit}`;
  }

  const rounded = Math.round(Number(value) * 100) / 100;
  if (!locale) {
    const [intPart, decPart] = rounded.toString().split(".");
    const formattedNum =
      intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
      (decPart ? `,${decPart}` : "");
    return `${formattedNum} m<sup>2</sup>`;
  }
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(rounded);
  return `${num} m<sup>2</sup>`;
};

// URL de la web en un idioma (el español va sin prefijo; en los demás, la
// ruta con las palabras de cada idioma: /en/residential/...)
const webUrl = (path, lang = DEFAULT_LANG) =>
  lang === DEFAULT_LANG
    ? `${process.env.FRONTEND_URL}${path}`
    : `${process.env.FRONTEND_URL}/${lang}${localizeWebPath(path, lang)}`;

const adWebUrl = (ad, lang) => webUrl(getPropertyUrl(ad), lang);

// Campos de texto libre que escribe el consultor
const MESSAGE_FIELDS = [
  "subject",
  "messageP1",
  "messageP2",
  "messageP3",
  "messageGoodbyeP1",
  "messageGoodbyeP2",
];
// La dirección del anuncio (adDirectionSelected) es una calle: no se traduce
const AD_TEXT_FIELDS = ["adComment", "titleEdited"];

const getAdId = (ad) => String(ad?._id || ad?.id || "");

// Título y descripción del anuncio en `lang`, desde la base de datos (el CRM
// manda el anuncio sin traducciones). `missing` indica si faltaba la
// traducción y ha salido en español.
const localizeAds = async (ads, lang) => {
  if (lang === DEFAULT_LANG || ads.length === 0) {
    return ads.map((ad) => ({ ad, missing: false }));
  }
  const Ad = mongoose.model("ads");
  const ids = ads.map(getAdId).filter((id) => mongoose.Types.ObjectId.isValid(id));
  const docs = await Ad.find({ _id: { $in: ids } })
    .select("title description translations")
    .lean();
  const byId = new Map(docs.map((doc) => [String(doc._id), doc]));

  return ads.map((ad) => {
    const doc = byId.get(getAdId(ad));
    if (!doc) return { ad, missing: true };
    const localized = localizeDocument(ENTITIES.AD, doc, lang);
    const hasTitle = Boolean(doc.translations?.[lang]?.title?.value);
    const hasDescription = Boolean(doc.translations?.[lang]?.description?.emailPDF?.value) ||
      !doc.description?.emailPDF;
    return {
      ad: {
        ...ad,
        title: localized.title ?? ad.title,
        description: {
          ...(ad.description || {}),
          emailPDF: localized.description?.emailPDF ?? ad.description?.emailPDF,
        },
      },
      missing: !(hasTitle && hasDescription),
    };
  });
};

// Aplica los textos del consultor de un idioma sobre un anuncio
const applyAdTexts = (ad, adTexts, lang) => {
  const out = { ...ad };
  AD_TEXT_FIELDS.forEach((field) => {
    if (adTexts && typeof adTexts[field] === "string") out[field] = adTexts[field];
  });
  // Un título editado en español no se manda a quien lee en otro idioma si no
  // ha llegado traducido: se usa el título traducido del anuncio
  if (lang !== DEFAULT_LANG && typeof adTexts?.titleEdited !== "string") {
    delete out.titleEdited;
  }
  return out;
};

// Copia del cuerpo de la petición con todo lo que cambia por idioma.
// Acepta los dos formatos: `ad` (un anuncio a varios contactos) y `ads`
// (varios anuncios a un contacto).
const buildLocalizedBody = async (body, lang) => {
  const texts = body.textsByLang?.[lang] || {};
  const out = { ...body };
  MESSAGE_FIELDS.forEach((field) => {
    if (typeof texts[field] === "string") out[field] = texts[field];
  });

  const missingAds = [];
  if (body.ad) {
    const [{ ad, missing }] = await localizeAds([body.ad], lang);
    out.ad = applyAdTexts(ad, texts.ads?.[getAdId(body.ad)] || texts.ad, lang);
    if (missing) missingAds.push(body.ad.adReference || getAdId(body.ad));
  }
  if (Array.isArray(body.ads)) {
    const localized = await localizeAds(body.ads, lang);
    out.ads = localized.map(({ ad, missing }, i) => {
      if (missing) missingAds.push(body.ads[i].adReference || getAdId(body.ads[i]));
      return applyAdTexts(ad, texts.ads?.[getAdId(body.ads[i])], lang);
    });
  }
  return { body: out, missingAds };
};

module.exports = {
  MATCHING_EMAIL_TEXTS: TEXTS,
  getMatchingEmailTexts,
  getUnsubscribePageTexts,
  formatEmailValue,
  webUrl,
  adWebUrl,
  buildLocalizedBody,
  MESSAGE_FIELDS,
  AD_TEXT_FIELDS,
};
