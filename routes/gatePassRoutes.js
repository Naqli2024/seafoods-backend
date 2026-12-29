const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  getGatePassSummary,
  createGatePass,
  updateGatePassStatus,
  logVisitor,
  checkoutVisitor,
} = require("../controllers/gatePassController");

router.get(
  "/summary",
  protect,
  authorize("Owner", "Plant", "Security", "Trade"),
  getGatePassSummary,
);
router.post(
  "/",
  protect,
  authorize("Owner", "Plant", "Security"),
  createGatePass,
);
router.patch(
  "/:id/status",
  protect,
  authorize("Owner", "Plant", "Security"),
  updateGatePassStatus,
);
router.post(
  "/visitors",
  protect,
  authorize("Owner", "Plant", "Security"),
  logVisitor,
);
router.patch(
  "/visitors/:id/checkout",
  protect,
  authorize("Owner", "Plant", "Security"),
  checkoutVisitor,
);

module.exports = router;
