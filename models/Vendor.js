const mongoose = require("mongoose");

const vendorSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },

    name: { type: String, required: true, trim: true }, // e.g. "Rajan Fisheries"
    centre: { type: String, required: true, trim: true }, // e.g. "Thoothukudi"
    phone: { type: String, trim: true },

    paymentTermsDays: { type: Number, default: 7 }, // e.g. 7, 10, 5, 14
    openingBalance: { type: Number, default: 0 }, // e.g. 310000
    advanceHeld: { type: Number, default: 0 }, // e.g. 180000

    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

// Prevent duplicate vendor name in the same tenant
vendorSchema.index({ tenantId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model("Vendor", vendorSchema);
