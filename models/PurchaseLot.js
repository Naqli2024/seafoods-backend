const mongoose = require("mongoose");

const purchaseLotSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },

    lotCode: { type: String, required: true, trim: true }, // e.g. "PL-0001"
    purchaseDate: { type: String, required: true, index: true }, // e.g. "2026-12-29"

    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      index: true,
    },

    product: { type: String, required: true, trim: true },
    quantityKg: { type: Number, required: true, min: 0 },
    ratePerKg: { type: Number, required: true, min: 0 },
    benchmarkPerKg: { type: Number, required: true, min: 0 },

    variancePct: { type: Number, default: 0 },
    amount: { type: Number, default: 0 },
    savingOrExcess: { type: Number, default: 0 },

    arrival: { type: String, default: "Today", trim: true },
    status: {
      type: String,
      enum: ["Open", "Received"],
      default: "Open",
    },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

purchaseLotSchema.index({ tenantId: 1, lotCode: 1 }, { unique: true });
purchaseLotSchema.index({ tenantId: 1, purchaseDate: 1 });

module.exports = mongoose.model("PurchaseLot", purchaseLotSchema);