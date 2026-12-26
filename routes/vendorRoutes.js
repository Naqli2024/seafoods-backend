const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/auth");
const { addVendor, listVendors } = require("../controllers/vendorController");

router.post("/", protect, authorize("Owner", "Accounts"), addVendor);
router.get("/", protect, authorize("Owner", "Accounts", "Plant"), listVendors);

module.exports = router;
