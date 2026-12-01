const { getBookingEmailTexts } = require("../utils/bookingEmailTexts");
const { getLanguageName } = require("../i18n");
const nodemailer = require("nodemailer");
const mongoose = require("mongoose");
const {
  getPasswordByEmail,
  getTaggedEmail,
  getPropertyUrl,
} = require("../utils/utils");
const Consultant = require("../models/consultant.model");
const Contact = require("./../models/contact.model");
const {
  getMatchingEmailTexts,
  getUnsubscribePageTexts,
  formatEmailValue,
  adWebUrl,
  webUrl,
  buildLocalizedBody,
} = require("../utils/matchingEmail");
const { getContactLanguage } = require("../utils/contactLanguage");

// Idioma con el que se está montando el HTML de un email. Las plantillas se
// montan de forma síncrona, así que basta con fijarlo justo antes y
// restaurarlo después (ver `renderInLang`).
let RENDER_LANG = "es";
const renderInLang = (lang, build) => {
  const previous = RENDER_LANG;
  RENDER_LANG = lang;
  try {
    return build();
  } finally {
    RENDER_LANG = previous;
  }
};

// Idioma de cada contacto, leído de la base de datos
const getContactLanguages = async (ids) => {
  const valid = ids.filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)));
  const contacts = await Contact.find({ _id: { $in: valid } }).select("language").lean();
  return new Map(contacts.map((c) => [String(c._id), getContactLanguage(c)]));
};

// --- 1. IMPORTACIONES DE AWS SES v3 ---
const { SESClient } = require("@aws-sdk/client-ses");

// --- 2. CONFIGURACIÓN DEL CLIENTE SES v3 ---
const sesClient = new SESClient({
  region: process.env.SES_REGION,
  credentials: {
    accessKeyId: process.env.SES_ACCESS_KEY,
    secretAccessKey: process.env.SES_SECRET_ACCESS_KEY,
  },
});

const transporter = nodemailer.createTransport({
  SES: { ses: sesClient, aws: require("@aws-sdk/client-ses") },
});

// 1. FUNCIÓN AUXILIAR (El "cerebro" centralizado)
const getFormattedValue = (value, ref) => formatEmailValue(value, ref, RENDER_LANG);

// 2. TUS FUNCIONES PRINCIPALES (Ahora súper limpias)
const maskTemplate = (value, ref) => {
  return `<p>${getFormattedValue(value, ref)}</p>`;
};

const maskTemplate2 = (value1, ref1, value2, ref2) => {
  const render1 = getFormattedValue(value1, ref1);
  const render2 = getFormattedValue(value2, ref2);

  return `<p>${render1} &nbsp; ${render2}</p>`;
};

const sendAdsToContact = async (req, res) => {
  const updatedConsultant = await Consultant.findOne({
    _id: req.body.consultant._id,
  });
  // Idioma del contacto y textos/anuncios en ese idioma
  const contactId = req.body.contact?._id || req.body.contact;
  const lang =
    (await getContactLanguages([contactId])).get(String(contactId)) ||
    getContactLanguage(req.body.contact);
  const { body } = await buildLocalizedBody(req.body, lang);
  const T = getMatchingEmailTexts(lang);
  const createAdsRows = (ads) => {
    return ads.map((ad) => {
      const pathFile = ad.images.main.split(" ").join("%20");
      const part = pathFile.split("/");
      const primeraParte = part[3];
      const path = pathFile.substring(pathFile.indexOf(primeraParte));
      const adUrl = adWebUrl(ad, lang);

      return `${
        ad.adDirectionSelected !== undefined
          ? `<div style="max-width:600px; margin:auto">
              <strong>${ad.adDirectionSelected}:</strong>
            </div>`
          : ``
      }
         <div style="max-width:600px; margin:auto">
         <div
          style="max-width:600px; margin:auto"
        >
          <table border="0" cellpadding="0" cellspacing="0" width="100%" style="border-spacing: 0px">
            <tbody>
              <tr>
                <td style="border-collapse:collapse; vertical-align:top">
                  <table
                    border="0"
                    cellpadding="0"
                    cellspacing="0"
                    width="100%"
                    style="border-spacing: 0px"
                  >
                    <tbody>
                    ${
                      ad.adComment
                        ? `<tr>
                        <td valign="top" style="border-collapse:collapse; vertical-align:top">
                          <span>&nbsp;</span>
                          <span>&nbsp;</span>  
                          <div
                            style="
                            max-width:600px;
                            margin:auto;
                            font-family:Helvetica;
                            text-align: justify;
                            color: #2b363d;
                            "
                          >
                            ${ad.adComment}
                            <span>&nbsp;</span>
                            <span>&nbsp;</span>
                          <br /><br />
                          </div>
                        </td>
                      </tr>`
                        : ``
                    }
                      <tr>
                        <td valign="top" style="border-collapse:collapse; vertical-align:top">
                          <h2 style="font-family:Helvetica; font-weight: bold; text-align:center">
                            <a
                              href="${adUrl}"
                              style="text-decoration: none; font-size: 19px; color: #2b363d"
                              target="_blank"
                              >
                                ${
                                  ad.titleEdited !== undefined
                                    ? ad.titleEdited
                                    : ad.title
                                }
                              </a
                            ><span>&nbsp;</span><br />
                          </h2>
                        </td>
                      </tr>
                      <tr>
                        <td valign="top" style="border-collapse:collapse; vertical-align:top">
                           <a
                           href=${adUrl}
                           target="_blank"
                           >
                            <img
                              src="${
                                !!ad.images.main
                                  ? ad.images.main
                                  : "https://images.assetsdelivery.com/compings_v2/pavelstasevich/pavelstasevich1811/pavelstasevich181101031.jpg"
                              }"
                              width="600px"
                              alt="${T.alt.adImage}"
                              style="display:block; font-size: 0px; margin:auto"
                                                          />
                          </a>
                        </td>
                      </tr>
                      <tr>
                        <td style="border-collapse:collapse; vertical-align:top; text-align:center">
                          <h2
                            style="padding: 10px 15px 10px 15px; color: #2b363d; font-size: 22px;"
                          >
                            ${
                              ad.adType.includes("Venta") &&
                              ad.adType.includes("Alquiler")
                                ? maskTemplate2(
                                    ad.sale.saleValue,
                                    "sale",
                                    ad.rent.rentValue,
                                    "rent",
                                  )
                                : ad.adType.includes("Venta")
                                  ? maskTemplate(ad.sale.saleValue, "sale")
                                  : maskTemplate(ad.rent.rentValue, "rent")
                            }
                          </h2>
                        </td>
                      </tr>
                      <tr>
                        <td
                          style="
                            border-collapse:collapse;
                            vertical-align:top;
                            text-align:center;
                            color: #2b363d;
                          "
                        >
                          ${T.ref} ${ad.adReference}<span>&nbsp;</span>
                        </td>
                      </tr>
                      <tr>
                        <td style="border-collapse:collapse; vertical-align:top">
                          <div
                            style="
                              max-width:600px;
                              margin:auto;
                              font-family:Helvetica;
                              text-align:left;
                            "
                          >
                            &nbsp;<span>&nbsp;</span>
                          </div>
                        </td>
                      </tr>
                      <tr>
                        <td valign="top" style="border-collapse:collapse; vertical-align:top"; text-align:center;>
                          <div
                            style="
                              
                              max-width:600px;
                              margin:auto;
                              font-family:Helvetica;
                              text-align:center;
                              color: #2b363d;
                            "
                          >
                            <p
                              style="
                              font-family:Helvetica;
                              text-align:center;
                              color: #2b363d;
                              "
                            >${ad.description.emailPDF}</p><span>&nbsp;</span
                            >
                            <a
                              href="${adUrl}"
                              target="_blank"
                              data-saferedirecturl="https://www.google.com/url?q="
                              style=" text-align:center; text-decoration: none; color: inherit; cursor: pointer; font-weight: bold; padding: 8px; border: 1px solid #2b363d"
                              >${T.viewOnWeb}</a
                            >
                            <span>&nbsp;</span>
                            <br /><br />
                          </div>
                          <table style="border-spacing: 0px; table-layout: fixed; width: 600px">
                            <tbody>
                            <span>&nbsp;</span>
                            <span>&nbsp;</span>  
                              <tr style="text-align:center">
                              ${
                                ad.plotSurface !== 0 &&
                                ad.plotSurface !== 999999999
                                  ? `<th>
                                  <img
                                    width="25px"
                                    height="25px"
                                    src="https://img.icons8.com/ios/25/000000/surface.png"
                                    alt="${T.alt.plot}"
                                    style="display:block; font-size: 0px; margin: 0px auto"
                                                                      />
                                </th>`
                                  : ``
                              }
                              ${
                                ad.buildSurface !== 0 &&
                                ad.buildSurface !== 999999999
                                  ? `<th>
                                  <img
                                    width="25px"
                                    height="25px"
                                    src="https://img.icons8.com/dotty/25/000000/structural.png"
                                    alt="${T.alt.built}"
                                    style="display:block; font-size: 0px; margin: 0px auto"
                                                                      />
                                </th>`
                                  : ``
                              }
                              ${
                                ad.quality.outdoorPool !== 0
                                  ? `<th>
                                  <img
                                    width="25px"
                                    height="25px"
                                    src="https://img.icons8.com/glyph-neue/25/000000/swimming-pool.png"
                                    alt="${T.alt.pool}"
                                    style="display:block; font-size: 0px; margin: 0px auto"
                                                                      />
                                </th>`
                                  : ``
                              }
                              ${
                                ad.quality.bathrooms !== 0 &&
                                ad.quality.bathrooms !== 999
                                  ? `<th>
                                  <img
                                    width="25px"
                                    height="25px"
                                    src="https://img.icons8.com/external-kiranshastry-lineal-kiranshastry/25/000000/external-bathtub-hygiene-kiranshastry-lineal-kiranshastry-2.png"
                                    alt="${T.alt.baths}"
                                    style="display:block; font-size: 0px; margin: 0px auto"
                                                                      />
                                </th>`
                                  : ``
                              }
                              ${
                                ad.quality.bedrooms !== 0 &&
                                ad.quality.bedrooms !== 999
                                  ? `<th>
                                  <img
                                    width="25px"
                                    height="25px"
                                    src="https://img.icons8.com/ios/25/000000/empty-bed.png"
                                    alt="${T.alt.beds}"
                                    style="display:block; font-size: 0px; margin: 0px auto"
                                                                      />
                                </th>`
                                  : ``
                              }
                              </tr>
                              <tr style="text-align:center; color: #2b363d">
                              ${
                                ad.plotSurface !== 0 &&
                                ad.plotSurface !== 999999999
                                  ? `<td style="border-collapse:collapse; vertical-align:top">
                                    ${maskTemplate(
                                      ad.plotSurface,
                                      "plotSurface",
                                    )}
                                  </td>`
                                  : ``
                              }
                              ${
                                ad.buildSurface !== 0 &&
                                ad.buildSurface !== 999999999
                                  ? `<td style="border-collapse:collapse; vertical-align:top">
                                    ${maskTemplate(
                                      ad.buildSurface,
                                      "buildSurface",
                                    )}
                                  </td>`
                                  : ``
                              }
                              ${
                                ad.quality.outdoorPool !== 0
                                  ? `<td style="border-collapse:collapse; vertical-align:top">
                                    <p>${ad.quality.outdoorPool}</p>
                                  </td>`
                                  : ``
                              }
                              ${
                                ad.quality.bathrooms !== 0 &&
                                ad.quality.bathrooms !== 999
                                  ? `<td style="border-collapse:collapse; vertical-align:top">
                                    <p>${ad.quality.bathrooms}</p>
                                 </td>`
                                  : ``
                              }
                              ${
                                ad.quality.bedrooms !== 0 &&
                                ad.quality.bedrooms !== 999
                                  ? `<td style="border-collapse:collapse; vertical-align:top">
                                    <p>${ad.quality.bedrooms}</p>
                                  </td>`
                                  : ``
                              }
                              </tr>
                            </tbody>
                          </table>
                        </td>
                      </tr>
                      <tr>
                        <td style="border-collapse:collapse; vertical-align:top">
                          <div
                            style="
                              max-width:600px;
                              margin:auto;
                              font-family:Helvetica;
                              text-align:left;
                            "
                          >
                            <br /><br />
                            <hr
                              width="100%"
                              style="
                                padding: 0px;
                                margin: 0px;
                                border: none;
                                max-width: 100%;
                                height: 1px;
                                background-color: #ddd;
                              "
                            />
                            <br />
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>`;
    });
  };

  const zonesHTML =
    updatedConsultant?.consultantEmailSignZones &&
    generateZonesHTML(updatedConsultant?.consultantEmailSignZones, lang);

  const transporter = nodemailer.createTransport({
    service: "Gmail",
    auth: {
      user: `${body.consultant.consultantEmail}`,
      pass: req.consultantToken,
    },
  });

  // En la vista previa no hace falta conectar con el correo
  if (!body.preview) transporter.verify(function (error, success) {
    if (error) {
      console.log(error);
    } else {
      console.log("Server is ready to take our messages");
    }
  });

  const bccWithTag = getTaggedEmail(
    body.consultant.consultantEmail,
    "peticiones",
  );

  const mailOptions = renderInLang(lang, () => ({
    from: `"${body.consultant.fullName}" <${body.consultant.consultantEmail}>`,
    to: `${body.contact.email}`,
    subject: `${body.subject}`,
    bcc: bccWithTag,
    headers: {
      "List-Unsubscribe": `<${process.env.BACKEND_URL}/mails/unsubscribe/${body.contact._id}>`,
      "X-Mailer": "GVRE-CRM",
    },
    html: `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
    <html
      xmlns="http://www.w3.org/1999/xhtml"
      xmlns:v="urn:schemas-microsoft-com:vml"
      xmlns:o="urn:schemas-microsoft-com:office:office"
    >
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
        <!--[if !mso]><!-->
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <!--<![endif]-->
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="format-detection" content="telephone=no" />
        <meta name="x-apple-disable-message-reformatting" />
        <title></title>
        <style type="text/css">
          @media screen {
            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 300;
              src: local(""),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnPKruRA.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnPKruQg.woff") format("woff");
            }

            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 400;
              src: local(""), url("https://fonts.gstatic.com/s/firasans/v10/va9E4kDNxMZdWfMOD5VflQ.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9E4kDNxMZdWfMOD5Vfkw.woff") format("woff");
            }

            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 500;
              src: local(""),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnZKvuRA.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnZKvuQg.woff") format("woff");
            }

            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 700;
              src: local(""),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnLK3uRA.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnLK3uQg.woff") format("woff");
            }

            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 800;
              src: local(""),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnMK7uRA.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnMK7uQg.woff") format("woff");
            }
          }
        </style>
        <style type="text/css">
          #outlook a {
            padding: 0;
          }

          .ReadMsgBody,
          .ExternalClass {
            width: 100%;
          }

          .ExternalClass,
          .ExternalClass p,
          .ExternalClass td,
          .ExternalClass div,
          .ExternalClass span,
          .ExternalClass font {
            line-height: 100%;
          }

          div[style*="margin: 14px 0"],
          div[style*="margin: 16px 0"] {
            margin: 0 !important;
          }

          table,
          td {
            mso-table-lspace: 0;
            mso-table-rspace: 0;
          }

          table,
          tr,
          td {
            border-collapse:collapse;
          }

          body,
          td,
          th,
          p,
          div,
          li,
          a,
          span {
            -webkit-text-size-adjust: 100%;
            -ms-text-size-adjust: 100%;
            mso-line-height-rule: exactly;
          }

          img {
            border: 0;
            outline: none;
            line-height: 100%;
            text-decoration: none;
            -ms-interpolation-mode: bicubic;
          }

          a[x-apple-data-detectors] {
            color: inherit !important;
            text-decoration: none !important;
          }

          body {
            margin: 0;
            padding: 0;
            width: 100% !important;
            -webkit-font-smoothing: antialiased;
          }

          .pc-gmail-fix {
            display: none;
            display: none !important;
          }

          @media screen and (min-width: 621px) {
            .pc-email-container {
              width: 620px !important;
            }
          }
        </style>
        <style type="text/css">
          @media screen and (max-width: 620px) {
            .pc-sm-mw-100pc {
              max-width: 100% !important;
            }

            .pc-sm-p-25-10-15 {
              padding: 25px 10px 15px !important;
            }
          }
        </style>
        <style type="text/css">
          @media screen and (max-width: 525px) {
            .pc-xs-w-100pc {
              width: 100% !important;
            }

            .pc-xs-p-10-0-0 {
              padding: 10px 0 0 !important;
            }

            .pc-xs-p-15-0-5 {
              padding: 15px 0 5px !important;
            }

            .pc-xs-br-disabled br {
              display: none !important;
            }
          }
        </style>
        <!--[if mso]>
          <style type="text/css">
            .pc-fb-font {
              font-family: Helvetica, Arial, sans-serif !important;
            }
          </style>
        <![endif]-->
        <!--[if gte mso 9
          ]><xml
            ><o:OfficeDocumentSettings><o:AllowPNG /><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml
          ><!
        [endif]-->
        </head>

      <body
        style="
          width: 100% !important;
          margin: 0;
          padding: 0;
          mso-line-height-rule: exactly;
          -webkit-font-smoothing: antialiased;
          -webkit-text-size-adjust: 100%;
          -ms-text-size-adjust: 100%;
          background-color: #ffffff;
        "
        class=""
      >
        <div>
          <table
            border="0"
            width="100%"
            height="100%"
            cellpadding="0"
            cellspacing="0"
            style="
              border-spacing: 0px;
              font-family: MyriadPro-Regular;
              font-size: 12px;
              font-style: normal;
              font-variant-caps: normal;
              font-weight: normal;
              letter-spacing: normal;
              text-align: start;
              text-indent: 0px;
              text-transform: none;
              white-space: normal;
              word-spacing: 0px;
              background-color: rgb(255, 255, 255);
              text-decoration: none;
            "
          >
            <tbody>
              <tr>
                <td
                  align="center"
                  valign="top"
                  bgcolor="#ffffff"
                  style="border-collapse:collapse; vertical-align:top; background-color: rgb(255, 255, 255)"
                >
                  <table
                    border="0"
                    width="648"
                    cellpadding="0"
                    cellspacing="0"
                    style="border-spacing: 0px; width: 648px; max-width: 648px"
                  >
                    <tbody>
                      <tr>
                        <td style="border-collapse:collapse; vertical-align:top">
                          <div style="max-width:600px; margin:auto; font-family:Helvetica; text-align:left">
                            &nbsp;<br />&nbsp;
                          </div>
                        </td>
                      </tr>
                      <tr>
                        <td
                          align="center"
                          style="
                            border-collapse:collapse;
                            vertical-align:top;
                            padding-left: 24px;
                            padding-right: 24px;
                            padding-top: 10px;
                            padding-bottom: 10px;
                            background-color: #2b363d;
                          "
                        >
                          <img
                            src="${process.env.BACKEND_URL}/Logo.png"
                            alt="${body.consultant.position}"
                            border="0"
                            width="70"
                            height="35"
                            hspace="0"
                            vspace="0"
                            style="display:block; font-size: 0px; max-width: 100%; height: auto"
                                                      />
                        </td>
                      </tr>
                      <tr>
                        <td
                          align="left"
                          style="
                            border-collapse:collapse;
                            vertical-align:top;
                            padding: 24px 24px 12px;
                            color: #222;
                            background-color: rgb(255, 255, 255);
                            font-family:Helvetica;
                            line-height: 1.5;
                            text-align:left;
                            outline: #ddd solid 1px;
                          "
                        >
                          <div style="max-width:600px; margin:auto">
                            ${body.messageP1}
                          </div>
                          <div style="max-width:600px; margin:auto"><br /></div>
                          <div style="max-width:600px; margin:auto">
                            ${body.messageP2}
                          </div>
                          <div style="max-width:600px; margin:auto"><br /></div>
                          <div style="max-width:600px; margin:auto">
                            ${body.messageP3}
                          </div>
                          <div style="max-width:600px; margin:auto"><br /></div>
                          <span>&nbsp;</span>
                          <span>&nbsp;</span>
                          ${createAdsRows(body.ads)}
                          <div style="max-width:600px; margin:auto">
                            ${body.messageGoodbyeP1}
                          </div>
                          <div style="max-width:600px; margin:auto"><br /></div>
                          <div style="max-width:600px; margin:auto">
                            ${body.messageGoodbyeP2}
                          </div>
                          <table cellpadding="0" cellspacing="0" border="0" style="border-spacing: 0px; width: 100%;">
                            <tbody style="width: 100%;">
                              <tr style="width: 100%;">
                                <td style="border-collapse:collapse; vertical-align:top; width: 100%;">
                                  <div style="max-width:600px; margin:auto; font-family:Helvetica; text-align:left">
                                    <br />
                                    <hr
                                      width="100%"
                                      style="
                                        padding: 0px;
                                        margin: 0px;
                                        border: none;
                                        max-width: 100%;
                                        height: 1px;
                                        background-color: #ddd;
                                      "
                                    />
                                    <br />
                                  </div>
                                </td>
                              </tr>
                              <tr>
                                <td
                                  align="center"
                                  style="
                                    border-collapse:collapse;
                                    vertical-align:top;
                                    font-family:Helvetica;
                                    font-size: 10.8px;
                                    color: #222;
                                    width: 100%;
                                    text-align:center;
                                  "
                                >
                                  <img
                                    src="${
                                      body.consultant.avatar
                                        ? body.consultant.avatar
                                        : `${process.env.BACKEND_URL}/Logo.png`
                                    }"
                                    alt="Agent portrait"
                                    border="0"
                                    width="60"
                                    height="60"
                                    hspace="0"
                                    vspace="0"
                                    style="
                                      display:block;
                                      font-size: 0px;
                                      border-top-left-radius: 50%;
                                      border-top-right-radius: 50%;
                                      border-bottom-right-radius: 50%;
                                      border-bottom-left-radius: 50%;
                                      margin: 0 auto;
                                    "
                                                                      />
                                  <br />
                                  <b>${body.consultant.fullName}</b>
                                  <br />
                                  ${
                                    body.consultant.profession
                                      ? `${body.consultant.position} | ${body.consultant.profession}`
                                      : `${body.consultant.position}`
                                  }
                                  <br />
                                  ${
                                    body.consultant.consultantPhoneNumber
                                      ? `${body.consultant.consultantMobileNumber} | ${body.consultant.consultantPhoneNumber}`
                                      : `${body.consultant.consultantMobileNumber}`
                                  }
                                  <br />
                                  ${
                                    body.consultant.offices &&
                                    body.consultant.offices.length > 0
                                      ? body.consultant.offices.join(" | ")
                                      : ""
                                  }
                                  <br />
                                  <a href="mailto:${
                                    body.consultant.consultantEmail
                                  }" target="_blank">
                                    ${body.consultant.consultantEmail}
                                  </a>
                                  <span>&nbsp;</span>
                                  <br />
                                  <br />
                                  ${
                                    updatedConsultant?.consultantEmailSignZones
                                      ? zonesHTML
                                      : ""
                                  }
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </td>
                      </tr>
                      <tr>
                        <td
                          align="left"
                          style="
                            border-collapse:collapse;
                            vertical-align:top;
                            font-family:Helvetica;
                            font-size: 8.399999618530273px;
                            color: #999;
                            padding-left: 24px;
                            padding-right: 24px;
                          "
                        >
                          <br />${T.unsubscribeQuestion}<span>&nbsp;</span
                          >
                          <a 
                            href="${process.env.BACKEND_URL}/mails/unsubscribe/${body.contact._id}"
                            style="color: #999"
                            target="_blank"
                          >
                          ${T.unsubscribe}
                          </a>
                          ><span>&nbsp;</span>&nbsp;<br />&nbsp;
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
          <img
            src=""
            alt=""
            width="1"
            height="1"
            border="0"
            style="
              display:block;
              font-size: 0px;
              font-family: MyriadPro-Regular;
              font-style: normal;
              font-variant-caps: normal;
              font-weight: normal;
              letter-spacing: normal;
              text-align: start;
              text-indent: 0px;
              text-transform: none;
              white-space: normal;
              word-spacing: 0px;
              background-color: rgb(255, 255, 255);
              text-decoration: none;
              height: 1px;
              width: 1px;
              border-width: 0px;
              margin: 0px;
              padding: 0px;
            "
                      />
        </div>
      </body>
    </html>`,
  }));

  // Vista previa: devuelve el email tal y como saldría, sin enviarlo
  if (req.body.preview) {
    const { missingAds } = await buildLocalizedBody(req.body, lang);
    return res.status(200).json({
      previews: {
        [lang]: { subject: mailOptions.subject, html: mailOptions.html, recipients: 1, missingAds },
      },
    });
  }

  transporter.sendMail(mailOptions, function (error, info) {
    if (error) {
      console.log(error);
      res.status(500).send(error.message);
    } else {
      res.status(200).json("Mensaje enviado");
    }
  });
};

const sendAdToContacts = async (req, res) => {
  const updatedConsultant = await Consultant.findOne({
    _id: req.body.consultant._id,
  });

  let counter = 1;

  const transporter = nodemailer.createTransport({
    SES: {
      ses: sesClient,
      aws: {
        SendRawEmailCommand: require("@aws-sdk/client-ses").SendRawEmailCommand,
      },
    },
  });

  transporter.verify(function (error, success) {
    if (error) {
      console.log(error);
    } else {
      console.log("Server is ready to take our messages");
    }
  });

  const sendMailWithDelay = (mailOptions, delay) => {
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        transporter.sendMail(mailOptions, (error, info) => {
          if (error) {
            console.error(error.message);
            reject(error);
          } else {
            console.log(`Correo ${counter++} enviado`);
            resolve(info);
          }
        });
      }, delay);
    });
  };

  // Plantilla de un idioma (se monta una vez por idioma presente)
  const buildBaseMailOptions = (lang, body) =>
    renderInLang(lang, () => {
      const T = getMatchingEmailTexts(lang);
      const zonesHTML =
        updatedConsultant?.consultantEmailSignZones &&
        generateZonesHTML(updatedConsultant?.consultantEmailSignZones, lang);
      const adUrl = adWebUrl(body.ad, lang);

      return {
    subject: `${body.subject}`,
    html: `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
    <html
      xmlns="http://www.w3.org/1999/xhtml"
      xmlns:v="urn:schemas-microsoft-com:vml"
      xmlns:o="urn:schemas-microsoft-com:office:office"
    >
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
        <!--[if !mso]><!-->
        <meta http-equiv="X-UA-Compatible" content="IE=edge" />
        <!--<![endif]-->
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="format-detection" content="telephone=no" />
        <meta name="x-apple-disable-message-reformatting" />
        <title></title>
        <style type="text/css">
          @media screen {
            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 300;
              src: local(""),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnPKruRA.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnPKruQg.woff") format("woff");
            }

            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 400;
              src: local(""), url("https://fonts.gstatic.com/s/firasans/v10/va9E4kDNxMZdWfMOD5VflQ.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9E4kDNxMZdWfMOD5Vfkw.woff") format("woff");
            }

            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 500;
              src: local(""),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnZKvuRA.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnZKvuQg.woff") format("woff");
            }

            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 700;
              src: local(""),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnLK3uRA.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnLK3uQg.woff") format("woff");
            }

            @font-face {
              font-family: "Fira Sans";
              font-style: normal;
              font-weight: 800;
              src: local(""),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnMK7uRA.woff2") format("woff2"),
                url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnMK7uQg.woff") format("woff");
            }
          }
        </style>
        <style type="text/css">
          #outlook a {
            padding: 0;
          }

          .ReadMsgBody,
          .ExternalClass {
            width: 100%;
          }

          .ExternalClass,
          .ExternalClass p,
          .ExternalClass td,
          .ExternalClass div,
          .ExternalClass span,
          .ExternalClass font {
            line-height: 100%;
          }

          div[style*="margin: 14px 0"],
          div[style*="margin: 16px 0"] {
            margin: 0 !important;
          }

          table,
          td {
            mso-table-lspace: 0;
            mso-table-rspace: 0;
          }

          table,
          tr,
          td {
            border-collapse:collapse;
          }

          body,
          td,
          th,
          p,
          div,
          li,
          a,
          span {
            -webkit-text-size-adjust: 100%;
            -ms-text-size-adjust: 100%;
            mso-line-height-rule: exactly;
          }

          img {
            border: 0;
            outline: none;
            line-height: 100%;
            text-decoration: none;
            -ms-interpolation-mode: bicubic;
          }

          a[x-apple-data-detectors] {
            color: inherit !important;
            text-decoration: none !important;
          }

          body {
            margin: 0;
            padding: 0;
            width: 100% !important;
            -webkit-font-smoothing: antialiased;
          }

          .pc-gmail-fix {
            display: none;
            display: none !important;
          }

          @media screen and (min-width: 621px) {
            .pc-email-container {
              width: 620px !important;
            }
          }
        </style>
        <style type="text/css">
          @media screen and (max-width: 620px) {
            .pc-sm-mw-100pc {
              max-width: 100% !important;
            }

            .pc-sm-p-25-10-15 {
              padding: 25px 10px 15px !important;
            }
          }
        </style>
        <style type="text/css">
          @media screen and (max-width: 525px) {
            .pc-xs-w-100pc {
              width: 100% !important;
            }

            .pc-xs-p-10-0-0 {
              padding: 10px 0 0 !important;
            }

            .pc-xs-p-15-0-5 {
              padding: 15px 0 5px !important;
            }

            .pc-xs-br-disabled br {
              display: none !important;
            }
          }
        </style>
        <!--[if mso]>
          <style type="text/css">
            .pc-fb-font {
              font-family: Helvetica, Arial, sans-serif !important;
            }
          </style>
        <![endif]-->
        <!--[if gte mso 9
          ]><xml
            ><o:OfficeDocumentSettings><o:AllowPNG /><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml
          ><!
        [endif]-->
      </head>

      <body
        style="
          width: 100% !important;
          margin: 0;
          padding: 0;
          mso-line-height-rule: exactly;
          -webkit-font-smoothing: antialiased;
          -webkit-text-size-adjust: 100%;
          -ms-text-size-adjust: 100%;
          background-color: #ffffff;
        "
        class=""
      >
        <div>
          <table
            border="0"
            width="100%"
            height="100%"
            cellpadding="0"
            cellspacing="0"
            style="
              border-spacing: 0px;
              font-family: MyriadPro-Regular;
              font-size: 12px;
              font-style: normal;
              font-variant-caps: normal;
              font-weight: normal;
              letter-spacing: normal;
              text-align: start;
              text-indent: 0px;
              text-transform: none;
              white-space: normal;
              word-spacing: 0px;
              background-color: rgb(255, 255, 255);
              text-decoration: none;
            "
          >
            <tbody>
              <tr>
                <td
                  align="center"
                  valign="top"
                  bgcolor="#ffffff"
                  style="border-collapse:collapse; vertical-align:top; background-color: rgb(255, 255, 255)"
                >
                  <table
                    border="0"
                    width="648"
                    cellpadding="0"
                    cellspacing="0"
                    style="border-spacing: 0px; width: 648px; max-width: 648px"
                  >
                    <tbody>
                      <tr>
                        <td style="border-collapse:collapse; vertical-align:top">
                          <div style="max-width:600px; margin:auto; font-family:Helvetica; text-align:left">
                            &nbsp;<br />&nbsp;
                          </div>
                        </td>
                      </tr>
                      <tr>
                        <td
                          align="center"
                          style="
                            border-collapse:collapse;
                            vertical-align:top;
                            padding-left: 24px;
                            padding-right: 24px;
                            padding-top: 10px;
                            padding-bottom: 10px;
                            background-color: #2b363d;
                          "
                        >
                          <img
                            src="${process.env.BACKEND_URL}/Logo.png"
                            alt="${body.consultant.position}"
                            border="0"
                            width="70"
                            height="35"
                            hspace="0"
                            vspace="0"
                            style="display:block; font-size: 0px; max-width: 100%; height: auto"
                                                      />
                        </td>
                      </tr>
                      <tr>
                        <td
                          align="left"
                          style="
                            border-collapse:collapse;
                            vertical-align:top;
                            padding: 24px 24px 12px;
                            color: #222;
                            background-color: rgb(255, 255, 255);
                            font-family:Helvetica;
                            line-height: 1.5;
                            text-align:left;
                            outline: #ddd solid 1px;
                          "
                        >
                          <div style="max-width:600px; margin:auto">
                            ${body.messageP1}
                          </div>
                          <div style="max-width:600px; margin:auto"><br /></div>
                          <div style="max-width:600px; margin:auto">
                            ${body.messageP2}
                          </div>
                          <div style="max-width:600px; margin:auto"><br /></div>
                          <div style="max-width:600px; margin:auto">
                            ${body.messageP3}
                          </div>
                          <div style="max-width:600px; margin:auto"><br /></div>
                          <span>&nbsp;</span>
                          <span>&nbsp;</span>
                          ${
                            body.ad.adDirectionSelected !== undefined
                              ? `<div style="max-width:600px; margin:auto">
                                <strong> ${body.ad.adDirectionSelected}:</strong>
                              </div>`
                              : ``
                          }
                          <div style="max-width:600px; margin:auto">
                            <div
                              style="max-width:600px; margin:auto"
                            >
                              <table border="0" cellpadding="0" cellspacing="0" width="100%" style="border-spacing: 0px">
                                <tbody>
                                  <tr>
                                    <td style="border-collapse:collapse; vertical-align:top">
                                      <table
                                        border="0"
                                        cellpadding="0"
                                        cellspacing="0"
                                        width="100%"
                                        style="border-spacing: 0px"
                                      >
                                        <tbody>
                                        ${
                                          body.ad.adComment
                                            ? `<tr>
                                              <td valign="top" style="border-collapse:collapse; vertical-align:top">
                                                <span>&nbsp;</span>
                                                <span>&nbsp;</span>
                                                <div
                                                  style="
                                                  max-width:600px;
                                                  margin:auto;
                                                  font-family:Helvetica;
                                                  text-align: justify;
                                                  color: #2b363d;
                                                  "
                                                >
                                                  ${body.ad.adComment}
                                                  <span>&nbsp;</span>
                                                  <span>&nbsp;</span>
                                                <br /><br />
                                                </div>
                                              </td>
                                            </tr>`
                                            : ``
                                        }
                                          <tr>
                                            <td valign="top" style="border-collapse:collapse; vertical-align:top">
                                              <h2 style="font-family:Helvetica; font-weight: bold; text-align:center">
                                                <a
                                                  href="${adUrl}"
                                                  style="text-decoration: none; font-size: 19px; color: #2b363d"
                                                  target="_blank"
                                                  >
                                                    ${
                                                      body.ad
                                                        .titleEdited !==
                                                      undefined
                                                        ? body.ad
                                                            .titleEdited
                                                        : body.ad.title
                                                    }
                                                  </a
                                                ><span>&nbsp;</span><br />
                                              </h2>
                                            </td>
                                          </tr>
                                          <tr>
                                            <td valign="top" style="border-collapse:collapse; vertical-align:top">
                                              <a
                                              href="${adUrl}"
                                              target="_blank"
                                              >
                                                <img
                                                  src="${
                                                    !!body.ad.images.main
                                                      ? body.ad.images.main
                                                          .split(" ")
                                                          .join("%20")
                                                      : "https://images.assetsdelivery.com/compings_v2/pavelstasevich/pavelstasevich1811/pavelstasevich181101031.jpg"
                                                  }"
                                                  width="600px"
                                                  alt="${T.alt.adImage}"
                                                  style="display:block; font-size: 0px; margin:auto"
                                                                                                  />
                                              </a>
                                            </td>
                                          </tr>
                                          <tr>
                                            <td style="border-collapse:collapse; vertical-align:top; text-align:center;">
                                              <h2
                                                style="padding: 10px 15px 10px 15px; color: #2b363d; font-size: 22px; text-align:center;"
                                              >
                                                ${
                                                  body.ad.adType.includes(
                                                    "Venta",
                                                  )
                                                    ? maskTemplate(
                                                        body.ad.sale
                                                          .saleValue,
                                                        "sale",
                                                      )
                                                    : maskTemplate(
                                                        body.ad.rent
                                                          .rentValue,
                                                        "rent",
                                                      )
                                                }
                                              </h2>
                                            </td>
                                          </tr>
                                          <tr>
                                            <td
                                              style="
                                                border-collapse:collapse;
                                                vertical-align:top;
                                                text-align:center;
                                                color: #2b363d;
                                              "
                                            >
                                              ${T.ref} ${
                                                body.ad.adReference
                                              }<span>&nbsp;</span>
                                            </td>
                                          </tr>
                                          <tr>
                                            <td style="border-collapse:collapse; vertical-align:top">
                                              <div
                                                style="
                                                  max-width:600px;
                                                  margin:auto;
                                                  font-family:Helvetica;
                                                  text-align:left;
                                                "
                                              >
                                                &nbsp;<span>&nbsp;</span>
                                              </div>
                                            </td>
                                          </tr>
                                          <tr>
                                            <td valign="top" style="border-collapse:collapse; vertical-align:top"; text-align:center>
                                              <div
                                                style="

                                                  max-width:600px;
                                                  margin:auto;
                                                  font-family:Helvetica;
                                                  text-align:center;
                                                  color: #2b363d;
                                                "
                                              >
                                                <p
                                                  style="
                                                    font-family:Helvetica;
                                                    text-align:center;
                                                    color: #2b363d;
                                                    
                                                  "
                                                >${
                                                  body.ad.description
                                                    .emailPDF
                                                }</p><span>&nbsp;</span
                                                >
                                                <a
                                                  href="${adUrl}"
                                                  target="_blank"
                                                  data-saferedirecturl="https://www.google.com/url?q="
                                                  style="text-align:center; text-decoration: none; color: inherit; cursor: pointer; font-weight: bold; padding: 8px; border: 1px solid #2b363d"
                                                  >${T.viewOnWeb}</a
                                                >
                                                <span>&nbsp;</span>
                                                <br /><br />
                                              </div>
                                              <table style="border-spacing: 0px; table-layout: fixed; width: 600px">
                                                <tbody>
                                                <span>&nbsp;</span>
                                                <span>&nbsp;</span>
                                                  <tr style="text-align:center">
                                                  ${
                                                    body.ad.plotSurface !==
                                                      0 &&
                                                    body.ad.plotSurface !==
                                                      999999999
                                                      ? `<th>
                                                      <img
                                                        width="25px"
                                                        height="25px"
                                                        src="https://img.icons8.com/ios/25/000000/surface.png"
                                                        alt="${T.alt.plot}"
                                                        style="display:block; font-size: 0px; margin: 0px auto"
                                                                                                              />
                                                    </th>`
                                                      : ``
                                                  }
                                                  ${
                                                    body.ad.buildSurface !==
                                                      0 &&
                                                    body.ad.buildSurface !==
                                                      999999999
                                                      ? `<th>
                                                      <img
                                                        width="25px"
                                                        height="25px"
                                                        src="https://img.icons8.com/dotty/25/000000/structural.png"
                                                        alt="${T.alt.built}"
                                                        style="display:block; font-size: 0px; margin: 0px auto"
                                                                                                              />
                                                    </th>`
                                                      : ``
                                                  }
                                                  ${
                                                    body.ad.quality
                                                      .outdoorPool !== 0
                                                      ? `<th>
                                                      <img
                                                        width="25px"
                                                        height="25px"
                                                        src="https://img.icons8.com/glyph-neue/25/000000/swimming-pool.png"
                                                        alt="${T.alt.pool}"
                                                        style="display:block; font-size: 0px; margin: 0px auto"
                                                                                                              />
                                                    </th>`
                                                      : ``
                                                  }
                                                  ${
                                                    body.ad.quality
                                                      .bathrooms !== 0 &&
                                                    body.ad.quality
                                                      .bathrooms !== 999
                                                      ? `<th>
                                                      <img
                                                        width="25px"
                                                        height="25px"
                                                        src="https://img.icons8.com/external-kiranshastry-lineal-kiranshastry/25/000000/external-bathtub-hygiene-kiranshastry-lineal-kiranshastry-2.png"
                                                        alt="${T.alt.baths}"
                                                        style="display:block; font-size: 0px; margin: 0px auto"
                                                                                                              />
                                                    </th>`
                                                      : ``
                                                  }
                                                  ${
                                                    body.ad.quality
                                                      .bedrooms !== 0 &&
                                                    body.ad.quality
                                                      .bedrooms !== 999
                                                      ? `<th>
                                                      <img
                                                        width="25px"
                                                        height="25px"
                                                        src="https://img.icons8.com/ios/25/000000/empty-bed.png"
                                                        alt="${T.alt.beds}"
                                                        style="display:block; font-size: 0px; margin: 0px auto"
                                                                                                              />
                                                    </th>`
                                                      : ``
                                                  }
                                                  </tr>
                                                  <tr style="text-align:center; color: #2b363d">
                                                    ${
                                                      body.ad
                                                        .plotSurface !== 0 &&
                                                      body.ad
                                                        .plotSurface !==
                                                        999999999
                                                        ? `<td style="border-collapse:collapse; vertical-align:top">
                                                          ${maskTemplate(
                                                            body.ad
                                                              .plotSurface,
                                                            "plotSurface",
                                                          )}
                                                        </td>`
                                                        : ``
                                                    }
                                                    ${
                                                      body.ad
                                                        .buildSurface !== 0 &&
                                                      body.ad
                                                        .buildSurface !==
                                                        999999999
                                                        ? `<td style="border-collapse:collapse; vertical-align:top">
                                                          ${maskTemplate(
                                                            body.ad
                                                              .buildSurface,
                                                            "buildSurface",
                                                          )}
                                                        </td>`
                                                        : ``
                                                    }
                                                    ${
                                                      body.ad.quality
                                                        .outdoorPool !== 0
                                                        ? `<td style="border-collapse:collapse; vertical-align:top">
                                                          <p>${body.ad.quality.outdoorPool}</p>
                                                        </td>`
                                                        : ``
                                                    }
                                                    ${
                                                      body.ad.quality
                                                        .bathrooms !== 0 &&
                                                      body.ad.quality
                                                        .bathrooms !== 999
                                                        ? `<td style="border-collapse:collapse; vertical-align:top">
                                                          <p>${body.ad.quality.bathrooms}</p>
                                                       </td>`
                                                        : ``
                                                    }
                                                    ${
                                                      body.ad.quality
                                                        .bedrooms !== 0 &&
                                                      body.ad.quality
                                                        .bedrooms !== 999
                                                        ? `<td style="border-collapse:collapse; vertical-align:top">
                                                          <p>${body.ad.quality.bedrooms}</p>
                                                        </td>`
                                                        : ``
                                                    }
                                                  </tr>
                                                </tbody>
                                              </table>
                                            </td>
                                          </tr>
                                          <tr>
                                            <td style="border-collapse:collapse; vertical-align:top">
                                              <div
                                                style="
                                                  max-width:600px;
                                                  margin:auto;
                                                  font-family:Helvetica;
                                                  text-align:left;
                                                "
                                              >
                                                <br /><br />
                                                <hr
                                                  width="100%"
                                                  style="
                                                    padding: 0px;
                                                    margin: 0px;
                                                    border: none;
                                                    max-width: 100%;
                                                    height: 1px;
                                                    background-color: #ddd;
                                                  "
                                                />
                                                <br />
                                              </div>
                                            </td>
                                          </tr>
                                        </tbody>
                                      </table>
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </div>

                          <div style="max-width:600px; margin:auto">
                            ${body.messageGoodbyeP1}
                          </div>
                          <div style="max-width:600px; margin:auto"><br /></div>
                          <div style="max-width:600px; margin:auto">
                            ${body.messageGoodbyeP2}
                          </div>
                          <table cellpadding="0" cellspacing="0" border="0" style="border-spacing: 0px; width: 100%;">
                            <tbody style="width: 100%;">
                              <tr style="width: 100%;">
                                <td style="border-collapse:collapse; vertical-align:top; width: 100%;">
                                  <div style="max-width:600px; margin:auto; font-family:Helvetica; text-align:left">
                                    <br />
                                    <hr
                                      width="100%"
                                      style="
                                        padding: 0px;
                                        margin: 0px;
                                        border: none;
                                        max-width: 100%;
                                        height: 1px;
                                        background-color: #ddd;
                                      "
                                    />
                                    <br />
                                  </div>
                                </td>
                              </tr>
                              <tr>
                                <td
                                  align="center"
                                  style="
                                    border-collapse:collapse;
                                    vertical-align:top;
                                    font-family:Helvetica;
                                    font-size: 10.8px;
                                    color: #222;
                                    width: 100%;
                                    text-align:center;
                                  "
                                >
                                  <img
                                    src="${
                                      body.consultant.avatar
                                        ? body.consultant.avatar
                                        : `${process.env.BACKEND_URL}/Logo.png`
                                    }"
                                    alt="Agent portrait"
                                    border="0"
                                    width="60"
                                    height="60"
                                    hspace="0"
                                    vspace="0"
                                    style="
                                      display:block;
                                      font-size: 0px;
                                      border-top-left-radius: 50%;
                                      border-top-right-radius: 50%;
                                      border-bottom-right-radius: 50%;
                                      border-bottom-left-radius: 50%;
                                      margin: 0 auto;
                                    "
                                                                      />
                                  <br />
                                  <b>${body.consultant.fullName}</b>
                                  <br />
                                  ${
                                    body.consultant.profession
                                      ? `${body.consultant.position} | ${body.consultant.profession}`
                                      : `${body.consultant.position}`
                                  }
                                  <br />
                                  ${
                                    body.consultant.consultantPhoneNumber
                                      ? `${body.consultant.consultantMobileNumber} | ${body.consultant.consultantPhoneNumber}`
                                      : `${body.consultant.consultantMobileNumber}`
                                  }
                                  <br />
                                  ${
                                    body.consultant.offices &&
                                    body.consultant.offices.length > 0
                                      ? body.consultant.offices.join(" | ")
                                      : ""
                                  }
                                  <br />
                                  <a href="mailto:${
                                    body.consultant.consultantEmail
                                  }" target="_blank">
                                    ${body.consultant.consultantEmail}
                                  </a>
                                  <span>&nbsp;</span>
                                  <br />
                                  <br />
                                  ${
                                    updatedConsultant?.consultantEmailSignZones
                                      ? zonesHTML
                                      : ""
                                  }
                                </td>
                              </tr>
                            </tbody>
                          </table>

                        </td>
                      </tr>
                      <tr>
                        <td
                          align="left"
                          style="
                            border-collapse:collapse;
                            vertical-align:top;
                            font-family:Helvetica;
                            font-size: 8.399999618530273px;
                            color: #999;
                            padding-left: 24px;
                            padding-right: 24px;
                          "
                        >
                          <br />${T.unsubscribeQuestion}<span>&nbsp;</span
                          > <a href="{{unsubscribeLink}}" style="color: #999" target="_blank">
  ${T.unsubscribe}
</a>
                          ><span>&nbsp;</span>&nbsp;<br />&nbsp;
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
          <img
            src=""
            alt=""
            width="1"
            height="1"
            border="0"
            style="
              display:block;
              font-size: 0px;
              font-family: MyriadPro-Regular;
              font-style: normal;
              font-variant-caps: normal;
              font-weight: normal;
              letter-spacing: normal;
              text-align: start;
              text-indent: 0px;
              text-transform: none;
              white-space: normal;
              word-spacing: 0px;
              background-color: rgb(255, 255, 255);
              text-decoration: none;
              height: 1px;
              width: 1px;
              border-width: 0px;
              margin: 0px;
              padding: 0px;
            "
                      />
        </div>
      </body>
    </html>`,
  };
    });

  const mailsByLang = new Map();
  const getBaseMailOptions = async (lang) => {
    if (!mailsByLang.has(lang)) {
      const { body } = await buildLocalizedBody(req.body, lang);
      mailsByLang.set(lang, buildBaseMailOptions(lang, body));
    }
    return mailsByLang.get(lang);
  };

  // Vista previa: devuelve el email de cada idioma presente, sin enviar nada
  if (req.body.preview) {
    const recipients = req.body.requestsToSend || [];
    const ids = recipients.map((r) => r.requestContact?._id || r.requestContact);
    const languages = await getContactLanguages(ids);
    const counts = {};
    recipients.forEach((r, i) => {
      const lang = languages.get(String(ids[i])) || getContactLanguage(r.requestContact);
      counts[lang] = (counts[lang] || 0) + 1;
    });
    const previews = {};
    for (const lang of Object.keys(counts)) {
      const { body, missingAds } = await buildLocalizedBody(req.body, lang);
      const base = buildBaseMailOptions(lang, body);
      previews[lang] = {
        subject: base.subject,
        html: base.html.replace(/{{unsubscribeLink}}/g, "#"),
        recipients: counts[lang],
        missingAds,
      };
    }
    return res.status(200).json({ previews });
  }

  const bccWithTag = getTaggedEmail(
    req.body.consultant.consultantEmail,
    "activos",
  );

  const sendEmails = async () => {
    const languages = await getContactLanguages(
      req.body.requestsToSend.map(
        (r) => r.requestContact?._id || r.requestContact,
      ),
    );
    for (let index = 0; index < req.body.requestsToSend.length; index++) {
      const recipient = req.body.requestsToSend[index];

      const contactId =
        recipient.requestContact?._id || recipient.requestContact;

      // VALIDACIÓN: Solo enviamos el correo si el ID es de Mongoose
      if (
        !contactId ||
        !mongoose.Types.ObjectId.isValid(contactId.toString())
      ) {
        console.error(
          `Omitiendo correo para el índice ${index}: ID de contacto no válido (${contactId})`,
        );
        continue;
      }

      const unsubscribeLink = `${process.env.BACKEND_URL}/mails/unsubscribe/${recipient.requestContact._id}`;

      const lang =
        languages.get(String(contactId)) ||
        getContactLanguage(recipient.requestContact);
      const baseMailOptions = await getBaseMailOptions(lang);
      const personalizedHtml = baseMailOptions.html.replace(
        /{{unsubscribeLink}}/g,
        unsubscribeLink,
      );
      const mailOptions = { ...baseMailOptions };
      mailOptions.headers = {
        "List-Unsubscribe": `<${process.env.BACKEND_URL}/mails/unsubscribe/${recipient.requestContact._id}>`,
        "X-Mailer": "GVRE-CRM",
      };
      mailOptions.from = `"${req.body.consultant.fullName}" <${req.body.consultant.consultantEmail}>`;
      mailOptions.to = recipient.requestContact.email;
      mailOptions.bcc = bccWithTag;
      mailOptions.html = personalizedHtml;

      await sendMailWithDelay(mailOptions, 800);
    }
  };

  sendEmails().catch(console.error);
  // Añadimos la respuesta para no dejar colgada la petición
  return res.status(200).json("Envío de correos iniciado en segundo plano");
};

const generateZonesHTML = (zones, lang = "es") => {
  const createZoneHTML = (zone) => {
    if (!zone || !zone.name) return "";

    // Ruta en español; al final se pasa a la web en el idioma del email
    let url = "";

    // Función auxiliar para normalizar slugs (solo como salvavidas)
    const formatSlug = (text) =>
      text
        .toLowerCase()
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, "-");

    // Recogemos los datos (usamos los guardados en BD, o los generamos si faltan)
    const zoneSlug = zone.slug ? zone.slug : formatSlug(zone.name);
    const zoneType = zone.zone ? zone.zone.trim() : "";

    // 1. MAPEADO DE RUTAS DINÁMICAS
    if (zoneType === "Residencial") {
      url += `/residencial/madrid/inmuebles/${zoneSlug}`;
    } else if (zoneType === "Patrimonial") {
      url += `/patrimonio/madrid/inmuebles/${zoneSlug}`;
    } else if (zoneType === "Campos Rústicos & Activos Singulares") {
      url += `/otros-activos-y-zonas/inmuebles`;
    } else if (zoneType === "Costa") {
      const citySegment = zone.subzone ? formatSlug(zone.subzone) : "espana";
      url += `/residencial/${citySegment}/inmuebles/${zoneSlug}`;
    } else {
      url += `/residencial/madrid/inmuebles`;
    }

    url = webUrl(url, lang);

    return `<td style="width: 33.33%; vertical-align:top;">
    <table role="presentation" style="margin: 0 auto; border: 1px solid #ccc; border-radius: 3px; width: 100%; height: 70px; overflow: hidden; font-family: Helvetica, Arial, sans-serif;">
      <tr>
        <td style="padding: 0; margin: 0; width: 100%; height: 80px;">
          <table role="presentation" style="width: 100%; height: 100%; border-collapse:collapse;">
            <tr>
              <td style="padding: 0; margin: 0; text-align:center; vertical-align: middle; width: 100%; height: 70px; background: url('${zone.image}') no-repeat center center; background-size: cover;">
                <a href="${url}" style="text-decoration: none; display:block; width: 100%; height: 100%; text-align:center;">
                  <span style="display: inline-block; vertical-align: middle; height: 100%;"></span>
                  <span style="display: inline-block; background-color: white; padding: 1px 3px; font-size: 10px; color: #2a373d; opacity: 90%; vertical-align: middle;">
                    ${zone.name}
                  </span>
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </td>`;
  };

  const priorityLevels = ["high", "medium", "low"];
  let html = "";
  priorityLevels.forEach((priority) => {
    const priorityZones = zones[priority];
    if (!priorityZones) return;
    let content = "";
    let count = 0;
    Object.keys(priorityZones).forEach((zoneKey) => {
      const zone = priorityZones[zoneKey];
      if (count % 3 === 0) {
        if (count !== 0) content += "</tr>";
        content += "<tr>";
      }
      content += createZoneHTML(zone);
      count++;
    });
    if (count % 3 !== 0) {
      while (count % 3 !== 0) {
        content += "<td></td>";
        count++;
      }
      content += "</tr>";
    }
    html += `<table role="presentation" style="width: 100%; border-collapse:collapse;">${content}</table>`;
  });
  return html;
};

const sendEmailReservationToClient = (req, res) => {
  const {
    contactName,
    contactSurname,
    contactEmail,
    contactPhone,
    contactMessage,
    activeReference,
    consultantEmail,
  } = req.body;
  const transporter = nodemailer.createTransport({
    service: "Gmail",
    auth: {
      user: "info@gvre.es",
      pass: getPasswordByEmail("info@gvre.es"),
    },
  });
  const emails = [consultantEmail];

  transporter.verify(function (error, success) {
    if (error) {
      console.log(error);
    } else {
      console.log("Server is ready to take our messages");
    }
  });

  const mailOptions = {
    from: `${contactName} ${contactSurname}`,
    to: emails,
    subject: `Petición desde la Web ${contactName} ${contactSurname}`,
    html: `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
        <html
          xmlns="http://www.w3.org/1999/xhtml"
          xmlns:v="urn:schemas-microsoft-com:vml"
          xmlns:o="urn:schemas-microsoft-com:office:office"
        >
          <head>
            <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
            <!--[if !mso]><!-->
            <meta http-equiv="X-UA-Compatible" content="IE=edge" />
            <!--<![endif]-->
            <meta name="viewport" content="width=device-width, initial-scale=1.0" />
            <meta name="format-detection" content="telephone=no" />
            <meta name="x-apple-disable-message-reformatting" />
            <title></title>
            <style type="text/css">
              @media screen {
                @font-face {
                  font-family: "Fira Sans";
                  font-style: normal;
                  font-weight: 300;
                  src: local(""),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnPKruRA.woff2") format("woff2"),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnPKruQg.woff") format("woff");
                }
    
                @font-face {
                  font-family: "Fira Sans";
                  font-style: normal;
                  font-weight: 400;
                  src: local(""), url("https://fonts.gstatic.com/s/firasans/v10/va9E4kDNxMZdWfMOD5VflQ.woff2") format("woff2"),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9E4kDNxMZdWfMOD5Vfkw.woff") format("woff");
                }
    
                @font-face {
                  font-family: "Fira Sans";
                  font-style: normal;
                  font-weight: 500;
                  src: local(""),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnZKvuRA.woff2") format("woff2"),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnZKvuQg.woff") format("woff");
                }
    
                @font-face {
                  font-family: "Fira Sans";
                  font-style: normal;
                  font-weight: 700;
                  src: local(""),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnLK3uRA.woff2") format("woff2"),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnLK3uQg.woff") format("woff");
                }
    
                @font-face {
                  font-family: "Fira Sans";
                  font-style: normal;
                  font-weight: 800;
                  src: local(""),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnMK7uRA.woff2") format("woff2"),
                    url("https://fonts.gstatic.com/s/firasans/v10/va9B4kDNxMZdWfMOD5VnMK7uQg.woff") format("woff");
                }
              }
            </style>
            <style type="text/css">
              #outlook a {
                padding: 0;
              }
    
              .ReadMsgBody,
              .ExternalClass {
                width: 100%;
              }
    
              .ExternalClass,
              .ExternalClass p,
              .ExternalClass td,
              .ExternalClass div,
              .ExternalClass span,
              .ExternalClass font {
                line-height: 100%;
              }
    
              div[style*="margin: 14px 0"],
              div[style*="margin: 16px 0"] {
                margin: 0 !important;
              }
    
              table,
              td {
                mso-table-lspace: 0;
                mso-table-rspace: 0;
              }
    
              table,
              tr,
              td {
                border-collapse:collapse;
              }
    
              body,
              td,
              th,
              p,
              div,
              li,
              a,
              span {
                -webkit-text-size-adjust: 100%;
                -ms-text-size-adjust: 100%;
                mso-line-height-rule: exactly;
              }
    
              img {
                border: 0;
                outline: none;
                line-height: 100%;
                text-decoration: none;
                -ms-interpolation-mode: bicubic;
              }
    
              a[x-apple-data-detectors] {
                color: inherit !important;
                text-decoration: none !important;
              }
    
              body {
                margin: 0;
                padding: 0;
                width: 100% !important;
                -webkit-font-smoothing: antialiased;
              }
    
              .pc-gmail-fix {
                display: none;
                display: none !important;
              }
    
              @media screen and (min-width: 621px) {
                .pc-email-container {
                  width: 620px !important;
                }
              }
            </style>
            <style type="text/css">
              @media screen and (max-width: 620px) {
                .pc-sm-mw-100pc {
                  max-width: 100% !important;
                }
    
                .pc-sm-p-25-10-15 {
                  padding: 25px 10px 15px !important;
                }
              }
            </style>
            <style type="text/css">
              @media screen and (max-width: 525px) {
                .pc-xs-w-100pc {
                  width: 100% !important;
                }
    
                .pc-xs-p-10-0-0 {
                  padding: 10px 0 0 !important;
                }
    
                .pc-xs-p-15-0-5 {
                  padding: 15px 0 5px !important;
                }
    
                .pc-xs-br-disabled br {
                  display: none !important;
                }
              }
            </style>
            <!--[if mso]>
              <style type="text/css">
                .pc-fb-font {
                  font-family: Helvetica, Arial, sans-serif !important;
                }
              </style>
            <![endif]-->
            <!--[if gte mso 9
              ]><xml
                ><o:OfficeDocumentSettings><o:AllowPNG /><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml
              ><!
            [endif]-->
            </head>
    
          <body
            style="
              width: 100% !important;
              margin: 0;
              padding: 0;
              mso-line-height-rule: exactly;
              -webkit-font-smoothing: antialiased;
              -webkit-text-size-adjust: 100%;
              -ms-text-size-adjust: 100%;
              background-color: #ffffff;
            "
            class=""
          >
            <div>
              <table
                border="0"
                width="100%"
                height="100%"
                cellpadding="0"
                cellspacing="0"
                style="
                  border-spacing: 0px;
                  font-family: MyriadPro-Regular;
                  font-size: 12px;
                  font-style: normal;
                  font-variant-caps: normal;
                  font-weight: normal;
                  letter-spacing: normal;
                  text-align: start;
                  text-indent: 0px;
                  text-transform: none;
                  white-space: normal;
                  word-spacing: 0px;
                  background-color: rgb(255, 255, 255);
                  text-decoration: none;
                "
              >
                <tbody>
                  <tr>
                    <td
                      align="center"
                      valign="top"
                      bgcolor="#ffffff"
                      style="border-collapse:collapse; vertical-align:top; background-color: rgb(255, 255, 255)"
                    >
                      <table
                        border="0"
                        width="648"
                        cellpadding="0"
                        cellspacing="0"
                        style="border-spacing: 0px; width: 648px; max-width: 648px"
                      >
                        <tbody>
                          <tr>
                            <td style="border-collapse:collapse; vertical-align:top">
                              <div style="max-width:600px; margin:auto; font-family:Helvetica; text-align:left">
                                &nbsp;<br />&nbsp;
                              </div>
                            </td>
                          </tr>
                          <tr>
                            <td
                              align="center"
                              style="
                                border-collapse:collapse;
                                vertical-align:top;
                                padding-left: 24px;
                                padding-right: 24px;
                                background-color: #2b363d;
                              "
                            >
                              <img
                                src="${process.env.BACKEND_URL}/Logo.png"
                                alt="Imagen logo de GV"
                                border="0"
                                width="100"
                                height="50"
                                hspace="0"
                                vspace="0"
                                style="display:block; font-size: 0px; max-width: 100%; height: auto"
                                                              />
                            </td>
                          </tr>
                          <tr>
                            <td
                              align="left"
                              style="
                                border-collapse:collapse;
                                vertical-align:top;
                                padding: 24px 24px 12px;
                                color: #222;
                                background-color: rgb(255, 255, 255);
                                font-family:Helvetica;
                                line-height: 1.5;
                                text-align:left;
                                outline: #ddd solid 1px;
                              "
                            >
                              
                              <div style="max-width:600px; margin:auto"><br /></div>
                              <div style="max-width:600px; margin:auto">
                                <p>
                                Hola, <br />
                                </p>
                                <p>
                                Hay una nueva petición de información desde la web
                                </p>
                                <ul>
                                  <li>Referencia del activo: ${activeReference}</li>
                                  <li>Nombre: ${contactName}</li>
                                  <li>Apellidos: ${contactSurname}</li>
                                  <li>Email: ${contactEmail}</li>
                                  <li>Teléfono: ${contactPhone}</li>
                                  <li>Mensaje: ${contactMessage}</li>
                                </ul>
                                <p>Un saludo,</p>
                                <p>Equipo de Attomo</p>
                              </div>
                              
                              <table cellpadding="0" cellspacing="0" border="0" style="border-spacing: 0px; width: 777.15625px">
                                <tbody>
                                  <tr>
                                    <td style="border-collapse:collapse; vertical-align:top">
                                      <div style="max-width:600px; margin:auto; font-family:Helvetica; text-align:left">
                                        <br />
                                        <hr
                                          width="100%"
                                          style="
                                            padding: 0px;
                                            margin: 0px;
                                            border: none;
                                            max-width: 100%;
                                            height: 1px;
                                            background-color: #ddd;
                                          "
                                        />
                                        <br />
                                      </div>
                                    </td>
                                  </tr>
                                  <tr>
                                    <td
                                      align="center"
                                      style="
                                        border-collapse:collapse;
                                        vertical-align:top;
                                        font-family:Helvetica;
                                        font-size: 10.800000190734863px;
                                        color: #222;
                                      "
                                    >
                                        <br />
                                        <b>Equipo de GVRE</b>
                                        <br />
                                        C. Lagasca, 36, Madrid | C. Isla de Oza, 16, Madrid
                                        <br />
                                        <a href="mailto:info@gvre.es" target="_blank">
                                          info@gvre.es
                                        </a>
                                        <span>&nbsp;</span>
                                        <br />
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                </tbody>
              </table>
              <img
                src=""
                alt=""
                width="1"
                height="1"
                border="0"
                style="
                  display:block;
                  font-size: 0px;
                  font-family: MyriadPro-Regular;
                  font-style: normal;
                  font-variant-caps: normal;
                  font-weight: normal;
                  letter-spacing: normal;
                  text-align: start;
                  text-indent: 0px;
                  text-transform: none;
                  white-space: normal;
                  word-spacing: 0px;
                  background-color: rgb(255, 255, 255);
                  text-decoration: none;
                  height: 1px;
                  width: 1px;
                  border-width: 0px;
                  margin: 0px;
                  padding: 0px;
                "
                              />
            </div>
          </body>
        </html>`,
  };

  transporter.sendMail(mailOptions, function (error, info) {
    if (error) {
      res.status(500).send(error.message);
    } else {
      res.status(200).json("Mensaje enviado");
    }
  });
};

const unsubscribeEmails = async (req, res) => {
  try {
    const contactId = req.params.id;

    // 🔥 BLINDAJE CONTRA BOTS: Si el ID es basura (ej. "NjliMTliNT"), cortamos la petición aquí
    if (!mongoose.Types.ObjectId.isValid(contactId)) {
      return res.status(400).send(`
        <html>
          <head><title>Enlace no válido</title></head>
          <body style="font-family: Helvetica, sans-serif; text-align:center; margin-top: 80px">
            <h2>Enlace incorrecto</h2>
            <p>Este enlace de desuscripción está corrupto o no es válido.</p>
          </body>
        </html>
      `);
    }

    // Búsqueda real (solo llegará aquí si es un usuario real haciendo clic en un ID bueno)
    const contact = await Contact.findByIdAndUpdate(
      contactId,
      { notReceiveCommunications: true },
      { new: true },
    );

    if (!contact) {
      return res.status(404).send("Contacto no encontrado.");
    }

    const page = getUnsubscribePageTexts(getContactLanguage(contact));
    res.send(`
      <html lang="${getContactLanguage(contact)}">
        <head><meta charset="utf-8" /><title>${page.title}</title></head>
        <body style="font-family: Helvetica, sans-serif; text-align:center; margin-top: 80px">
          <h2>${page.heading}</h2>
          <p>${page.text}</p>
        </body>
      </html>
    `);
  } catch (error) {
    console.error(error);
    res.status(500).send("Error al procesar la baja.");
  }
};

// ──────────────────────────────────────────────────────────────────────────────
// 1) Tabla de configuración por origen.
//    Añadir un nuevo formulario = añadir una entrada aquí.
// ──────────────────────────────────────────────────────────────────────────────
const SOURCE_CONFIG = {
  contact_general: {
    label: "Contacto General (Web)",
    subjectPrefix: "[WEB - CONTACTO]",
    buildSubject: ({ nombre }) => `Consulta web de ${nombre}`,
  },
  ad_detail: {
    label: "Ficha de Inmueble",
    subjectPrefix: "[WEB - INMUEBLE]",
    buildSubject: ({ adReference, nombre }) =>
      `Petición Inmueble ${adReference || ""} - ${nombre}`,
  },
  off_market: {
    label: "Solicitud Off Market",
    subjectPrefix: "[WEB - OFF MARKET]",
    buildSubject: ({ adReference, nombre }) =>
      adReference
        ? `Off Market ${adReference} - ${nombre}`
        : `Solicitud Off Market - ${nombre}`,
  },
  booking: {
    label: "Solicitud de Cita",
    subjectPrefix: "[WEB - CITA]",
    buildSubject: ({ adReference, nombre }) =>
      `Solicitud de Cita ${adReference || ""} - ${nombre}`,
  },
};

const sendWebEmail = async (req, res) => {
  const {
    source,
    nombre,
    email,
    telefono,
    mensaje,
    adId,
    adTitle,
    adReference,
    adConsultant,
    bookingDate,
    bookingTime,
  } = req.body;

  // Validación del origen
  const config = SOURCE_CONFIG[source];
  if (!config) {
    return res.status(400).json({
      success: false,
      message: `Origen de formulario no válido: "${source}"`,
    });
  }

  const isBooking = source === "booking";

  try {
    // 1. DESTINATARIO
    let recipientEmail = "info@gvre.es";
    let consultantName = "Equipo GVRE";

    if (adConsultant) {
      const consultant = await Consultant.findById(adConsultant)
        .select("consultantEmail fullName")
        .lean();

      if (consultant?.consultantEmail) {
        recipientEmail = consultant.consultantEmail;
        consultantName = consultant.fullName;
      }
    }

    // 2. SECCIÓN DEL INMUEBLE (si aplica)
    const adSection = adId
      ? `<div style="margin-top: 20px; padding: 15px; background-color: #f9f9f9; border-left: 4px solid #2b363d;">
           <p style="margin: 0; font-size: 12px; color: #999; text-transform: uppercase;">Inmueble de interés:</p>
           <p style="margin: 5px 0 0 0; font-weight: bold;">${adTitle || "Sin título"}</p>
           <p style="margin: 2px 0 0 0; font-size: 13px;">Ref: ${adReference || adId}</p>
           <p style="margin: 10px 0 0 0; font-size: 11px; color: #666;">Asignado a: <strong>${consultantName}</strong></p>
         </div>`
      : `<div style="margin-top: 20px; padding: 15px; border: 1px dashed #ccc;">
           <p style="margin: 0; font-style: italic; color: #666;">Consulta sin inmueble asociado</p>
         </div>`;

    // 3. BANNER DE ORIGEN — bien visible arriba del correo
    const sourceBanner = `
      <div style="background-color:#2b363d; color:#fff; padding:10px 16px; font-size:12px; letter-spacing:1px; text-transform:uppercase; font-family:Helvetica,sans-serif;">
        Origen: ${config.label}
      </div>
    `;

    // 4. CORREO AL CONSULTOR
    const mailToConsultant = {
      from: `"Web GVRE" <info@gvre.es>`,
      to: recipientEmail,
      replyTo: email,
      subject: `${config.subjectPrefix} ${config.buildSubject({ nombre, adReference })}`,
      html: `
        <div style="font-family: Helvetica, sans-serif; color: #2b363d; max-width:600px; border: 1px solid #eee;">
          ${sourceBanner}
          <div style="padding: 20px;">
            <h2 style="font-weight: lighter; color: #2b363d;">Nueva solicitud recibida</h2>
            <p style="color: #666; font-size: 14px;">Hola ${consultantName.split(" ")[0]}, tienes una nueva petición desde la web:</p>
            <hr style="border: none; border-top: 1px solid #eee;" />
            <p><strong>Nombre:</strong> ${nombre}</p>
            <p><strong>Email:</strong> ${email}</p>
            <p><strong>Teléfono:</strong> ${telefono || "No facilitado"}</p>
            <p><strong>Mensaje:</strong><br/> ${mensaje || "Sin mensaje"}</p>
            ${req.lang ? `<p><strong>Idioma de la web:</strong> ${getLanguageName(req.lang) || req.lang}</p>` : ""}
            ${adSection}
            <p style="font-size: 10px; color: #999; margin-top: 30px; border-top: 1px solid #eee; padding-top: 10px;">
              Enviado desde: <strong>${config.label}</strong>
            </p>
          </div>
        </div>
      `,
    };

    const emailPromises = [transporter.sendMail(mailToConsultant)];

    // 5. CORREO AL CLIENTE — solo para reservas
    if (isBooking && email && bookingDate && bookingTime) {
      const [year, month, day] = bookingDate.split("-");
      const formattedDate = `${day}/${month}/${year}`;

      // En el idioma en que el cliente estaba viendo la web (español si no llega)
      const tx = getBookingEmailTexts(req.lang);
      const mailToClient = {
        from: `"GV Real Estate" <info@gvre.es>`,
        to: email,
        subject: tx.subject,
        html: `
          <div style="font-family: Helvetica, sans-serif; color: #2b363d; max-width:600px; border: 1px solid #eee; padding: 30px;">
            <h2 style="font-weight: lighter; color: #2b363d; text-align:center;">${tx.title}</h2>
            <p style="font-size: 15px; line-height: 1.5;">${tx.hello(nombre)}</p>
            <p style="font-size: 15px; line-height: 1.5;">
              ${tx.received(adReference)}
            </p>
            <div style="background-color: #f9f9f9; padding: 15px; margin: 20px 0; border-left: 4px solid #2b363d;">
              <p style="margin: 5px 0;"><strong>${tx.date}:</strong> ${formattedDate}</p>
              <p style="margin: 5px 0;"><strong>${tx.time}:</strong> ${bookingTime}</p>
            </div>
            <p style="font-size: 15px; line-height: 1.5;">
              ${tx.next(consultantName)}
            </p>
            <p style="font-size: 15px; line-height: 1.5; margin-top: 30px;">
              ${tx.regards}<br/>
              <strong>${tx.team}</strong>
            </p>
            <hr style="border: none; border-top: 1px solid #eee; margin-top: 40px;" />
            <p style="font-size: 11px; color: #999; text-align:center;">
              ${tx.footer}
            </p>
          </div>
        `,
      };

      emailPromises.push(transporter.sendMail(mailToClient));
    }

    await Promise.all(emailPromises);

    return res.status(200).json({
      success: true,
      message: "Email procesado correctamente.",
    });
  } catch (error) {
    console.error("Error en sendWebEmail:", error);
    return res.status(500).json({
      success: false,
      message: "Error al procesar el envío del email",
      error: error.message,
    });
  }
};

module.exports = {
  sendAdsToContact,
  sendAdToContacts,
  sendEmailReservationToClient,
  unsubscribeEmails,
  sendWebEmail,
};
