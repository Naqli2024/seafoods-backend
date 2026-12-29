const mongoose = require("mongoose");

const exportOrderSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },
    orderSlipId: { type: mongoose.Schema.Types.ObjectId, ref: "OrderSlip" },
    orderCode: { type: String, required: true, trim: true }, // e.g. ORD-1042
    orderSlipCode: { type: String, trim: true }, // optional link to OS-0001
    customerName: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true }, // e.g. DE, US, JP, NO
    product: { type: String, required: true, trim: true }, // e.g. Vannamei HLSO 26/30
    qtyMt: { type: Number, required: true, min: 0 },
    ratePerKgUsd: { type: Number, required: true, min: 0 },
    usdToInrRate: { type: Number, default: 84 },
    orderValueInr: { type: Number, required: true, min: 0 }, // rupees
    linkedLc: { type: String, default: "", trim: true }, // e.g. LC-0092
    linkedLot: { type: String, default: "", trim: true }, // e.g. PL-0312 or PL-0001
    status: {
      type: String,
      enum: [
        "Awaiting LC",
        "Pre-Production",
        "In Production",
        "Ready to Dispatch",
        "Shipped",
      ],
      default: "Awaiting LC",
    },
    marginPct: { type: Number, default: null }, // null when Pending
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

exportOrderSchema.index({ tenantId: 1, orderCode: 1 }, { unique: true });

module.exports = mongoose.model("ExportOrder", exportOrderSchema);
