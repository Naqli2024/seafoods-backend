const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  createPurchaseLot,
  listPurchaseLots,
  getAllPurchaseLots,
  getVendorSlips,
  rateAndPostVendorSlip,
} = require("../controllers/purchaseLotController");

router.get(
  "/",
  protect,
  authorize("Owner", "Accounts", "Plant"),
  listPurchaseLots,
);
router.get(
  "/all",
  protect,
  authorize("Owner", "Accounts", "Plant", "Trade"),
  getAllPurchaseLots,
);
router.post("/", protect, authorize("Owner", "Accounts"), createPurchaseLot);

router.get(
  "/vendor-slips",
  protect,
  authorize("Owner", "Accounts", "Plant"),
  getVendorSlips,
);
router.patch(
  "/vendor-slips/:id/rate-post",
  protect,
  authorize("Owner", "Accounts"),
  rateAndPostVendorSlip,
);

module.exports = router;
