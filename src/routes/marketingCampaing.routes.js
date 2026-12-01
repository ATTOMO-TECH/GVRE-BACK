const express = require("express");
const { upload } = require("../middlewares/file.middleware");
const {
  marketingCampaignCreate,
  marketingCampaignUpdate,
  marketingCampaignDelete,
  marketingCampaignSendStatus,
  marketingCampaignsGetAll,
} = require("../controllers/marketingCampaing.controller");
const {
  sendEmailCampaignToContacts,
} = require("../middlewares/senEmailCampaign.middleware");
const {
  contactGetAllByMarketingsCampaigns,
} = require("../controllers/contact.controller");
const {
  getConsultantTokenById,
} = require("../controllers/consultant.controller");
const {
  campaignTranslationsGet,
  campaignTranslationsTranslate,
  campaignTranslationSave,
  campaignRecipientLanguages,
} = require("../controllers/campaignTranslation.controller");

const router = express.Router();

router.get("/", marketingCampaignsGetAll);

// Campañas en varios idiomas
router.get("/translations/:idCampaign", campaignTranslationsGet);
router.post("/translations/:idCampaign/translate", campaignTranslationsTranslate);
router.put("/translations/:idCampaign/:lang", campaignTranslationSave);
router.post("/recipientLanguages", campaignRecipientLanguages);
router.get("/:id", () => {});

router.post("/create", marketingCampaignCreate);
router.put("/edit/:idCampaign", marketingCampaignUpdate);
router.post("/sendEmail", getConsultantTokenById, sendEmailCampaignToContacts);
router.get("/sendStatus/:idSend", marketingCampaignSendStatus);

router.delete("/delete/:idCampaign", marketingCampaignDelete);

module.exports = router;
