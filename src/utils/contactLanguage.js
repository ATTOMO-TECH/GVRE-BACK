// Idioma en el que un contacto recibe los emails (matching y campañas).
// Son los mismos idiomas de la web. Los contactos creados antes de existir el
// campo no lo tienen y cuentan como español.

const { DEFAULT_LANG, TRANSLATION_LANGS } = require("../i18n");

const CONTACT_LANGUAGES = Object.freeze([DEFAULT_LANG, ...TRANSLATION_LANGS]);

const isContactLanguage = (value) => CONTACT_LANGUAGES.includes(value);

// Idioma de un contacto (o de lo que llegue en una petición), con el español
// como valor por defecto
const getContactLanguage = (contactOrValue) => {
  const value =
    typeof contactOrValue === "string" ? contactOrValue : contactOrValue?.language;
  return isContactLanguage(value) ? value : DEFAULT_LANG;
};

// Condición de Mongo para el filtro de idiomas del CRM ("es,en"). Si se pide
// español, incluye los contactos que aún no tienen idioma. Devuelve null si
// no hay filtro válido.
const buildLanguageFilter = (param) => {
  const list = String(param || "")
    .split(",")
    .map((lang) => lang.trim())
    .filter(isContactLanguage);
  if (list.length === 0) return null;

  return list.includes(DEFAULT_LANG)
    ? { $or: [{ language: { $in: list } }, { language: { $exists: false } }, { language: null }] }
    : { language: { $in: list } };
};

module.exports = {
  CONTACT_LANGUAGES,
  isContactLanguage,
  getContactLanguage,
  buildLanguageFilter,
};
