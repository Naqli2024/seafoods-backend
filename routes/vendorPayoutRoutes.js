const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  createVendorPayout,
  getPayoutsAndPayables,
} = require("../controllers/vendorPayoutController");

router.post("/", protect, authorize("Owner", "Accounts"), createVendorPayout);
router.get("/", protect, authorize("Owner", "Accounts"), getPayoutsAndPayables);

module.exports = router;
