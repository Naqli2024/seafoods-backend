const mongoose = require("mongoose");

const alertLogSchema = new mongoose.Schema(
  {
    triggerTempC: { type: Number, required: true },
    targetTempC: { type: Number, required: true },
    durationText: { type: String, default: "Ongoing" },
    status: { type: String, enum: ["Ongoing", "Resolved"], default: "Ongoing" },
    loggedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const doorLogSchema = new mongoose.Schema(
  {
    openedBy: { type: String, required: true, trim: true },
    purpose: { type: String, required: true, trim: true },
    durationMin: { type: Number, default: 1 },
    openedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const tempLogSchema = new mongoose.Schema(
  {
    tempC: { type: Number, required: true },
    state: {
      type: String,
      enum: ["Normal", "Deviation", "Recovering"],
      default: "Normal",
    },
    recordedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const coldChamberSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },
    code: { type: String, required: true, trim: true }, // e.g. CH-01
    name: { type: String, required: true, trim: true }, // e.g. Chamber 1
    capacityMt: { type: Number, required: true, min: 0 },
    currentTempC: { type: Number, required: true },
    targetTempC: { type: Number, default: -22 },
    doorOpensToday: { type: Number, default: 0 },
    powerKwhToday: { type: Number, default: 0 },
    alerts: [alertLogSchema],
    doorLogs: [doorLogSchema],
    powerCostPerKwh: { type: Number, default: 10 }, // e.g. ₹10/kWh or tenant rate
    tempLogs: [tempLogSchema],
  },
  { timestamps: true }
);

coldChamberSchema.index({ tenantId: 1, code: 1 }, { unique: true });

module.exports = mongoose.model("ColdChamber", coldChamberSchema);