const mongoose = require("mongoose");

const vendorPayoutSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },

    // e.g. "PV-0001"
    voucherCode: { type: String, required: true, trim: true },

    // e.g. "2026-12-24"
    payoutDate: { type: String, required: true, index: true },

    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      index: true,
    },

    mode: {
      type: String,
      enum: ["UPI", "NEFT", "RTGS", "Cash", "Cheque"],
      default: "UPI",
    },

    amount: { type: Number, required: true, min: 1 },
    notes: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

vendorPayoutSchema.index({ tenantId: 1, voucherCode: 1 }, { unique: true });
vendorPayoutSchema.index({ tenantId: 1, payoutDate: 1 });

module.exports = mongoose.model("VendorPayout", vendorPayoutSchema);
