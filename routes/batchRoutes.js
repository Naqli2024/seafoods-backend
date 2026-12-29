const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  createReceivingSlip,
  getReceivingSummary,
  updateLandingQc,
  getPeelingSummary,
  savePeelingSlip,
  getPrepSummary,
  savePrepSlip,
} = require("../controllers/batchController");
const {
  createOrderSlip,
  getOrderSlips,
  getGradingSummary,
  saveGradingSlip,
} = require("../controllers/gradingController");
const {
  getFreezingSummary,
  saveFreezingSlip,
  getPackingSummary,
  savePackingSlip,
} = require("../controllers/freezingPackingController");
const {
  getWarehouseSummary,
  savePutawaySlip,
  saveDispatchSlip,
  getColdStorageSummary,
  logChamberTelemetry,
  resolveChamberAlert,
} = require("../controllers/warehouseController");

//Receiving
router.get(
  "/receiving-summary",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getReceivingSummary,
);
router.post(
  "/receiving",
  protect,
  authorize("Owner", "Plant"),
  createReceivingSlip,
);
router.patch(
  "/:id/landing-qc",
  protect,
  authorize("Owner", "Plant"),
  updateLandingQc,
);

// Peeling/cleaning
router.get(
  "/peeling-summary",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getPeelingSummary,
);
router.patch(
  "/:id/peeling",
  protect,
  authorize("Owner", "Plant"),
  savePeelingSlip,
);

// Preprocessing
router.get(
  "/prep-summary",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getPrepSummary,
);
router.patch("/:id/prep", protect, authorize("Owner", "Plant"), savePrepSlip);

// Grading
router.get(
  "/order-slips",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getOrderSlips,
);
router.post(
  "/order-slips",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  createOrderSlip,
);
router.get(
  "/grading-summary",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getGradingSummary,
);
router.patch(
  "/:id/grading",
  protect,
  authorize("Owner", "Plant"),
  saveGradingSlip,
);

// Freezing
router.get(
  "/freezing-summary",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getFreezingSummary,
);
router.patch(
  "/:id/freezing",
  protect,
  authorize("Owner", "Plant"),
  saveFreezingSlip,
);

// Packing
router.get(
  "/packing-summary",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getPackingSummary,
);
router.patch(
  "/:id/packing",
  protect,
  authorize("Owner", "Plant"),
  savePackingSlip,
);

// warehouse/coldstorage
router.get(
  "/warehouse-summary",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getWarehouseSummary,
);
router.patch(
  "/:id/putaway",
  protect,
  authorize("Owner", "Plant"),
  savePutawaySlip,
);
router.patch(
  "/:id/dispatch",
  protect,
  authorize("Owner", "Plant"),
  saveDispatchSlip,
);
router.get(
  "/cold-storage",
  protect,
  authorize("Owner", "Plant", "Accounts"),
  getColdStorageSummary,
);
router.post(
  "/cold-storage/:code/telemetry",
  protect,
  authorize("Owner", "Plant"),
  logChamberTelemetry,
);
router.patch(
  "/cold-storage/:code/alerts/:alertId/resolve",
  protect,
  authorize("Owner", "Plant"),
  resolveChamberAlert
);

module.exports = router;
