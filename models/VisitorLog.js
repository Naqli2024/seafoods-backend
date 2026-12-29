const mongoose = require("mongoose");

const visitorLogSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },
    name: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, trim: true },
    purpose: { type: String, required: true, trim: true }, // e.g. Auditor, Lab Technician
    inTime: { type: Date, default: Date.now },
    outTime: { type: Date },
    status: { type: String, enum: ["Inside", "Exited"], default: "Inside" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

module.exports = mongoose.model("VisitorLog", visitorLogSchema);
