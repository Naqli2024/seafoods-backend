const mongoose = require("mongoose");

const vendorSlipSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },

    // e.g. "VS-0001"
    slipCode: { type: String, required: true, trim: true },

    // e.g. "BT-0291"
    batchCode: { type: String, trim: true },

    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      index: true,
    },

    purchaseLotId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PurchaseLot",
      index: true,
    },

    kg: { type: Number, required: true, min: 0 },
    ratePerKg: { type: Number, default: null }, // null until rated & posted

    status: {
      type: String,
      enum: ["Posted", "Pending Accounts", "On hold (QC fail)"],
      default: "Pending Accounts",
    },

    postedAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

vendorSlipSchema.index({ tenantId: 1, slipCode: 1 }, { unique: true });

module.exports = mongoose.model("VendorSlip", vendorSlipSchema);
