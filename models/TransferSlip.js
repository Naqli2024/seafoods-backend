const mongoose = require("mongoose");

const transferSlipSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },
    slipCode: { type: String, required: true, trim: true }, // e.g. IPT-0001
    lotCode: { type: String, trim: true }, // e.g. PL-0001 or BTH-0001
    batchId: { type: mongoose.Schema.Types.ObjectId, ref: "Batch" },
    fromZone: { type: String, required: true },
    toZone: { type: String, required: true },
    fromPremises: { type: String, required: true },
    toPremises: { type: String, required: true },
    kg: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["Raised", "Received"], default: "Raised" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

transferSlipSchema.index({ tenantId: 1, slipCode: 1 }, { unique: true });

module.exports = mongoose.model("TransferSlip", transferSlipSchema);
