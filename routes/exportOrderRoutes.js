const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const {
  getExportOrders,
  createExportOrder,
  updateExportOrderStatus,
} = require("../controllers/exportOrderController");

router.get("/", protect, authorize("Owner", "Trade", "Accounts", "Plant"), getExportOrders);
router.post("/", protect, authorize("Owner", "Trade"), createExportOrder);
router.patch("/:id/status", protect, authorize("Owner", "Trade"), updateExportOrderStatus);

module.exports = router;