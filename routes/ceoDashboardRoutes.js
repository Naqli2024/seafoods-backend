const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const { getCeoDashboard } = require("../controllers/ceoDashboardController");

router.get(
  "/ceo",
  protect,
  authorize("Owner", "Accounts", "Plant", "Trade"),
  getCeoDashboard,
);

module.exports = router;
