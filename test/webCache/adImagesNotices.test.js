// La web guarda sus páginas en caché y solo las renueva cuando el backend la
// avisa. Aquí se comprueba que cambiar las fotos de un anuncio, borrarlo o
// reasignarlo envía el aviso. Modelo, S3 y web simulados: no toca nada real.

const test = require("node:test");
const assert = require("node:assert/strict");

Object.assign(process.env, {
  S3_ENDPOINT: "http://127.0.0.1:9",
  BUCKET_NAME: "gvre-test",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  FRONTEND_URL: "http://web.test",
  REVALIDATE_TOKEN: "test",
  ENABLE_REVALIDATION: "true",
});

const mongoose = require("mongoose");
const fileMiddleware = require("../../src/middlewares/file.middleware");
const Ad = require("../../src/models/ad.model");
const controller = require("../../src/controllers/ad.controller");

const FOTO = "https://gvre-test.fra1.cdn.digitaloceanspaces.com/1-foto.jpg";
const CARDS = ["ads-list", "home-data", "similar-ads"];

let ad;
let notices;
let webFails;

test.beforeEach(() => {
  notices = [];
  webFails = false;
  ad = {
    _id: "a1",
    slug: "piso-en-almagro",
    showOnWeb: true,
    adStatus: "Activo",
    featuredOnMain: false,
    images: { main: FOTO, media: FOTO, blueprint: [FOTO], others: [FOTO] },
  };

  global.fetch = async (url) => {
    if (webFails) throw new Error("web caída");
    notices.push(new URL(url).searchParams.get("tags").split(",").sort());
    return { ok: true, status: 200, json: async () => ({}) };
  };
  fileMiddleware.s3.send = async () => ({});
  mongoose.connection.db = {
    collection: () => ({
      find: () => ({
        toArray: async () => [],
        async *[Symbol.asyncIterator]() {},
      }),
    }),
  };

  Ad.findById = () => {
    const result = Promise.resolve(structuredClone(ad));
    result.lean = async () => structuredClone(ad);
    return result;
  };
  Ad.findByIdAndUpdate = async () => structuredClone(ad);
  Ad.findByIdAndDelete = async () => structuredClone(ad);
  Ad.updateMany = async () => ({ modifiedCount: 2 });
});

const call = async (handler, req) => {
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  };
  let error;
  await handler({ params: { id: "a1" }, body: {}, ...req }, res, (err) => {
    error = err;
  });
  if (error) throw error;
  await new Promise((resolve) => setImmediate(resolve));
  return res;
};

const file = { key: "2-nueva.jpg", location: FOTO };

const PHOTO_ACTIONS = [
  ["subir principal", controller.adMainImageUpload, { file }],
  ["subir galería", controller.adOthersImagesUpload, { files: [file] }],
  ["borrar principal", controller.adMainImagesDelete, { body: { toDelete: FOTO } }],
  ["borrar de la galería", controller.adOthersImagesDelete, { body: { toDelete: [FOTO] } }],
  ["reordenar galería", controller.adUpdateImageOrder, { body: { from: "others", urls: [FOTO] } }],
];

for (const [name, handler, req] of PHOTO_ACTIONS) {
  test(`${name}: avisa a la ficha y a las tarjetas`, async () => {
    const res = await call(handler, req);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(notices, [["ad-piso-en-almagro", ...CARDS].sort()]);
  });
}

test("los planos solo avisan a la ficha", async () => {
  await call(controller.adBlueprintImageUpload, { files: [file] });
  await call(controller.adBlueprintImagesDelete, { body: { toDelete: [FOTO] } });
  assert.deepEqual(notices, [["ad-piso-en-almagro"], ["ad-piso-en-almagro"]]);
});

test("el vídeo avisa a la ficha y a la home", async () => {
  await call(controller.adMediaImageUpload, { file });
  assert.deepEqual(notices, [["ad-piso-en-almagro", "home-data"]]);
});

test("un anuncio oculto solo avisa a su ficha", async () => {
  ad.showOnWeb = false;
  await call(controller.adMainImageUpload, { file });
  await call(controller.adDelete);
  assert.deepEqual(notices, [["ad-piso-en-almagro"], ["ad-piso-en-almagro"]]);
});

test("borrar un anuncio publicado y destacado avisa a todo", async () => {
  ad.featuredOnMain = true;
  await call(controller.adDelete);
  assert.deepEqual(notices, [
    ["ad-piso-en-almagro", ...CARDS, "featured-ads", "filter-stats", "inventory-zones"].sort(),
  ]);
});

test("reasignar los anuncios de un consultor avisa a todas las fichas", async () => {
  await call(controller.adUpdateManyConsultantByConsultantId, {
    params: { currentConsultant: "c1" },
    body: [{ consultant: "c2" }],
  });
  assert.equal(notices.length, 1);
  assert.ok(notices[0].includes("ad-details"));
});

test("si la web no responde, el CRM guarda igual", async () => {
  webFails = true;
  const res = await call(controller.adMainImageUpload, { file });
  assert.equal(res.statusCode, 200);
});
