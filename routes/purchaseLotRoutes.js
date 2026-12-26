const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  createPurchaseLot,
  listPurchaseLots,
} = require("../controllers/purchaseLotController");

router.post("/", protect, authorize("Owner", "Accounts"), createPurchaseLot);
router.get("/", protect, authorize("Owner", "Accounts", "Plant"), listPurchaseLots);

module.exports = router;