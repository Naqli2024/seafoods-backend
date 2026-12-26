const mongoose = require("mongoose");

const monthlyRateSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },

    // e.g. "2026-12"
    month: { type: String, required: true, index: true },

    // e.g. "Vannamei", "Tiger Prawn", "Squid", "Cuttlefish"
    product: { type: String, required: true, trim: true },

    rateType: {
      type: String,
      enum: ["Fixed", "Market"],
      default: "Market",
    },

    standardRatePerKg: { type: Number, required: true, min: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

monthlyRateSchema.index(
  { tenantId: 1, month: 1, product: 1 },
  { unique: true },
);

module.exports = mongoose.model("MonthlyRate", monthlyRateSchema);
