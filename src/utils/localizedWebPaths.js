// Direcciones de la web pública traducidas. Mismo diccionario y misma lógica
// que la web (NEW-GVRE-WEB/src/i18n/localizedSegments.ts) y que el CRM
// (src/functions/translations/localized-web-paths.js): si cambia en uno, hay
// que cambiarlo en los tres.
//
// Las rutas se escriben en español (/patrimonio/madrid/inmuebles/oficina/venta/x)
// y en inglés, francés y alemán la web usa las palabras de cada idioma
// (/en/commercial/madrid/properties/office/sale/x). Solo cambian las palabras
// fijas en su posición; ciudades, barrios y el nombre del anuncio o del blog
// se quedan igual. En español nada cambia.

const DEFAULT_LOCALE = "es";

// Primer segmento de la ruta (secciones y páginas)
const SECTION_WORDS = {
  residencial: { en: "residential", fr: "residentiel", de: "wohnen" },
  patrimonio: { en: "commercial", fr: "patrimoine", de: "gewerbe" },
  "otros-activos-y-zonas": {
    en: "other-assets-and-areas",
    fr: "autres-actifs-et-zones",
    de: "weitere-objekte-und-regionen",
  },
  "quienes-somos": { en: "about-us", fr: "qui-sommes-nous", de: "ueber-uns" },
  servicios: { en: "services", fr: "services", de: "leistungen" },
  contacto: { en: "contact", fr: "contact", de: "kontakt" },
  actualidad: { en: "news", fr: "actualites", de: "aktuelles" },
  faqs: { en: "faqs", fr: "faq", de: "faq" },
  "aviso-legal": { en: "legal-notice", fr: "mentions-legales", de: "impressum" },
  "politica-de-privacidad": {
    en: "privacy-policy",
    fr: "politique-de-confidentialite",
    de: "datenschutz",
  },
  "politica-de-cookies": {
    en: "cookie-policy",
    fr: "politique-de-cookies",
    de: "cookie-richtlinie",
  },
};

const LISTING_WORD = {
  inmuebles: { en: "properties", fr: "biens", de: "immobilien" },
};

const OPERATION_WORDS = {
  venta: { en: "sale", fr: "vente", de: "kaufen" },
  alquiler: { en: "rent", fr: "location", de: "mieten" },
};

const PROPERTY_TYPE_WORDS = {
  casa: { en: "house", fr: "maison", de: "haus" },
  piso: { en: "apartment", fr: "appartement", de: "wohnung" },
  parcela: { en: "plot", fr: "terrain", de: "grundstueck" },
  atico: { en: "penthouse", fr: "penthouse", de: "penthouse" },
  bajo: { en: "ground-floor", fr: "rez-de-chaussee", de: "erdgeschoss" },
  oficina: { en: "office", fr: "bureau", de: "buero" },
  edificio: { en: "building", fr: "immeuble", de: "gebaeude" },
  local: { en: "retail-unit", fr: "local-commercial", de: "ladenlokal" },
  nave: { en: "warehouse", fr: "entrepot", de: "halle" },
  suelo: { en: "land", fr: "terrain-a-batir", de: "bauland" },
  finca: { en: "estate", fr: "domaine", de: "landgut" },
  "casa-de-campo": { en: "country-house", fr: "maison-de-campagne", de: "landhaus" },
  "activo-singular": { en: "unique-asset", fr: "bien-d-exception", de: "besonderes-objekt" },
};

const buildDictionary = (words) => {
  const reverse = new Map();
  Object.entries(words).forEach(([es, translations]) => {
    reverse.set(es, es);
    Object.values(translations).forEach((word) => reverse.set(word, es));
  });
  return {
    toLocale: (word, locale) => {
      const es = reverse.get(word);
      if (!es) return word;
      return locale === DEFAULT_LOCALE ? es : words[es][locale] || es;
    },
    toSpanish: (word) => reverse.get(word),
  };
};

const SECTIONS = buildDictionary(SECTION_WORDS);
const LISTING = buildDictionary(LISTING_WORD);
const OPERATIONS = buildDictionary(OPERATION_WORDS);
const TYPES = buildDictionary(PROPERTY_TYPE_WORDS);

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const mapTypeList = (segment, locale) => {
  const decoded = safeDecode(segment).toLowerCase();
  const tokens = decoded.split(",");
  if (tokens.length === 0 || tokens.some((t) => !TYPES.toSpanish(t))) return null;
  const mapped = tokens.map((t) => TYPES.toLocale(t, locale)).join(",");
  return mapped === decoded ? segment : mapped;
};

const mapPath = (pathname, locale) => {
  if (!pathname || pathname === "/") return pathname;
  const segments = pathname.split("/");
  if (segments.length < 2 || !SECTIONS.toSpanish(segments[1])) return pathname;

  const mapWord = (dict, word) => {
    const mapped = dict.toLocale(word, locale);
    return mapped === word ? word : mapped;
  };
  segments[1] = mapWord(SECTIONS, segments[1]);

  const listingIndex = segments.findIndex((s, i) => i > 1 && LISTING.toSpanish(s));
  if (listingIndex === -1) return segments.join("/");
  segments[listingIndex] = mapWord(LISTING, segments[listingIndex]);

  let i = listingIndex + 1;
  if (i < segments.length) {
    const types = mapTypeList(segments[i], locale);
    if (types !== null) {
      segments[i] = types;
      i++;
    }
  }
  for (; i < segments.length; i++) {
    if (OPERATIONS.toSpanish(segments[i])) {
      segments[i] = mapWord(OPERATIONS, segments[i]);
      break;
    }
  }
  return segments.join("/");
};

const mapQuery = (search, locale) => {
  if (!search || search === "?") return search;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const value = params.get("propertyType");
  if (value === null) return search;
  const mapped = mapTypeList(value, locale);
  if (mapped === null || mapped === value) return search;
  params.set("propertyType", mapped);
  return `?${params.toString().replace(/%2C/gi, ",")}`;
};

const splitHref = (href) => {
  const hashIndex = href.indexOf("#");
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const queryIndex = withoutHash.indexOf("?");
  return {
    pathname: queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash,
    search: queryIndex >= 0 ? withoutHash.slice(queryIndex) : "",
    hash,
  };
};

// Ruta en español → ruta en `locale` (sin prefijo de idioma). En español,
// tal cual.
const localizeWebPath = (path, locale) => {
  if (!locale || locale === DEFAULT_LOCALE) return path;
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return path;
  const { pathname, search, hash } = splitHref(path);
  return `${mapPath(pathname, locale)}${mapQuery(search, locale)}${hash}`;
};

module.exports = { localizeWebPath };
