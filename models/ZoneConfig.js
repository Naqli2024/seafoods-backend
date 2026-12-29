const mongoose = require("mongoose");

const zoneItemSchema = new mongoose.Schema(
  {
    key: { type: String, required: true }, // Purchase, Receiving, Peeling, Pre-processing, Grading, Freezing, Packing, Warehouse
    order: { type: Number, required: true },
    label: { type: String, required: true },
    shortLabel: { type: String, required: true },
    premises: { type: String, required: true },
    slips: { type: String, required: true },
    handOff: {
      type: String,
      enum: ["Inter-premises transfer", "Same premises", "Dispatch"],
      default: "Same premises",
    },
    routePath: { type: String, required: true },
  },
  { _id: false },
);

const zoneConfigSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, unique: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },
    premisesOptions: {
      type: [String],
      default: [
        "Head office (Accounts)",
        "Premises 1 — Main plant",
        "Premises 2 — Cold store",
      ],
    },
    zones: { type: [zoneItemSchema], default: [] },
  },
  { timestamps: true },
);

module.exports = mongoose.model("ZoneConfig", zoneConfigSchema);
