const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },

    eventKey: { type: String, required: true, trim: true }, // e.g. "RECEIVING_SLIP_CREATED"
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },

    module: { type: String, trim: true }, // "Vendor", "PurchaseLot", "Receiving", "Peeling", etc.
    zone: { type: String, trim: true }, // "Receiving", "PreProcessing", etc.
    entityType: { type: String, trim: true }, // "Batch", "PurchaseLot", "VendorPayout"
    entityId: { type: mongoose.Schema.Types.ObjectId },
    entityCode: { type: String, trim: true }, // e.g. "BTH-0001", "CS-0001"

    severity: {
      type: String,
      enum: ["info", "success", "warning", "alert"],
      default: "info",
    },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },

    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true },
);

notificationSchema.index({ tenantId: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
