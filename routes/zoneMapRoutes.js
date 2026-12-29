const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  getZoneMap,
  updateZonePremises,
  createTransferSlip,
} = require("../controllers/zoneMapController");

router.get(
  "/",
  protect,
  authorize("Owner", "Plant", "Accounts", "Trade"),
  getZoneMap,
);
router.patch(
  "/premises",
  protect,
  authorize("Owner", "Plant"),
  updateZonePremises,
);
router.post(
  "/transfer-slips",
  protect,
  authorize("Owner", "Plant"),
  createTransferSlip,
);

module.exports = router;
