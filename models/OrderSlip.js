const mongoose = require("mongoose");

const orderSlipSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },

    slipCode: { type: String, required: true, trim: true }, // e.g. OS-0001
    orderRef: { type: String, required: true, trim: true }, // e.g. ORD-1042
    customerName: { type: String, required: true, trim: true }, // e.g. Seafresh GmbH
    species: { type: String, required: true, trim: true }, // e.g. Vannamei
    grade: { type: String, required: true, trim: true }, // e.g. 26/30
    frozenForm: { type: String, required: true, trim: true }, // e.g. HLSO Block, PD IQF
    packSpec: { type: String, required: true, trim: true }, // e.g. Customer spec · 10 kg

    requiredKg: { type: Number, required: true, min: 0 },
    gradedKg: { type: Number, default: 0, min: 0 },
    packedKg: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["Open", "Partially Graded", "Fulfilled"],
      default: "Open",
    },
  },
  { timestamps: true },
);

orderSlipSchema.index({ tenantId: 1, slipCode: 1 }, { unique: true });

module.exports = mongoose.model("OrderSlip", orderSlipSchema);
