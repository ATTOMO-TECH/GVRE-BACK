const express = require("express");
const {
  sendAdsToContact,
  sendAdToContacts,
  sendEmailReservationToClient,
  unsubscribeEmails,
  sendWebEmail,
} = require("../controllers/mails.controller");
const {
  getConsultantTokenById,
} = require("../controllers/consultant.controller");
const {
  previewMatchingTranslations,
} = require("../controllers/matchingPreview.controller");
const { isAuth } = require("../middlewares/auth.middleware");

const router = express.Router();

router.post("/sendAdsToContact", getConsultantTokenById, sendAdsToContact);
router.post("/sendAdToContacts", getConsultantTokenById, sendAdToContacts);
// Vista previa por idioma (traduce con DeepL el texto del consultor, no envía)
router.post("/preview-translations", isAuth, previewMatchingTranslations);
router.post("/webReservations", sendEmailReservationToClient);
router.get("/unsubscribe/:id", unsubscribeEmails);

router.post("/send-web-email", sendWebEmail);

module.exports = router;
