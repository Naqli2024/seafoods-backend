const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  getMonthlyRates,
  upsertMonthlyRate,
} = require("../controllers/monthlyRateController");

router.get("/", protect, authorize("Owner", "Accounts", "Plant"), getMonthlyRates);
router.put("/", protect, authorize("Owner", "Accounts"), upsertMonthlyRate);

module.exports = router;