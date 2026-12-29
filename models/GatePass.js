const mongoose = require("mongoose");

const gatePassSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },
    passCode: { type: String, required: true, trim: true }, // e.g. GP-0001
    vehicleNo: { type: String, required: true, trim: true },
    driverName: { type: String, required: true, trim: true },
    purpose: { type: String, required: true, trim: true }, // e.g. HLSO Dispatch, Raw Material In
    direction: { type: String, enum: ["IN", "OUT"], required: true },
    status: {
      type: String,
      enum: ["Entered", "Exited", "Return Pending", "Returned"],
      default: "Entered",
    },
    isReturnable: { type: Boolean, default: false },
    materialKg: { type: Number, default: 0, min: 0 }, // used for MATERIAL OUT KPI
    linkedBatchCode: { type: String, trim: true }, // e.g. BTH-0001
    linkedOrderCode: { type: String, trim: true }, // e.g. ORD-0001
    loggedAt: { type: Date, default: Date.now },
    exitedAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

gatePassSchema.index({ tenantId: 1, passCode: 1 }, { unique: true });

module.exports = mongoose.model("GatePass", gatePassSchema);
