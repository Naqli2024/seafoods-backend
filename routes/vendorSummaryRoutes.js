const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  getVendorSummary,
  getVendorRankings,
} = require("../controllers/vendorSummaryController");

router.get("/summary", protect, authorize("Owner", "Accounts", "Plant"), getVendorSummary);
router.get("/rankings", protect, authorize("Owner", "Accounts", "Plant"), getVendorRankings);

module.exports = router;