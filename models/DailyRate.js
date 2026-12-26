const mongoose = require("mongoose");

const dailyRateSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },

    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
      index: true,
    },

    // Store date as "YYYY-MM-DD" so today's board is easy to query
    rateDate: { type: String, required: true, index: true },

    // Flexible map so Vannamei, Tiger Prawn, Squid, Cuttlefish (or new species) all work
    quotes: {
      type: Map,
      of: Number,
      default: {},
    },

    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

// One rate board row per vendor per day inside a tenant
dailyRateSchema.index(
  { tenantId: 1, vendorId: 1, rateDate: 1 },
  { unique: true },
);

module.exports = mongoose.model("DailyRate", dailyRateSchema);
