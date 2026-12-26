const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  getDailyRateBoard,
  upsertVendorDailyRate,
} = require("../controllers/dailyRateController");

router.get("/", protect, authorize("Owner", "Accounts", "Plant"), getDailyRateBoard);
router.put("/:vendorId", protect, authorize("Owner", "Accounts"), upsertVendorDailyRate);

module.exports = router;