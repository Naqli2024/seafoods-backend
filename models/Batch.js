const mongoose = require("mongoose");

const batchSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    facilityId: { type: String, default: "PLANT-01" },
    premises: { type: String, default: "Premises 1 - Main plant" },

    slipCode: { type: String, required: true, trim: true }, // e.g. RS-0001
    batchCode: { type: String, required: true, trim: true }, // e.g. BTH-0001

    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor" },
    purchaseLotId: { type: mongoose.Schema.Types.ObjectId, ref: "PurchaseLot" },
    lotCode: { type: String, trim: true }, // snapshot e.g. PL-0001
    forOrderRef: { type: String, default: "Stock", trim: true }, // e.g. Stock or ORD-1039

    species: { type: String, required: true, trim: true },
    currentZone: {
      type: String,
      enum: [
        "Receiving",
        "Peeling",
        "PreProcessing",
        "Grading",
        "Freezing",
        "Packing",
        "Warehouse",
        "Dispatch",
      ],
      default: "Receiving",
      index: true,
    },

    receiving: {
      vendorSlipNo: { type: String, trim: true }, // e.g. RJ-7781
      landingBay: { type: String, default: "Landing Bay 1", trim: true },
      vendorSlipKg: { type: Number, required: true, min: 0 },
      plantScaleKg: { type: Number, required: true, min: 0 },
      varianceKg: { type: Number, default: 0 },
      variancePct: { type: Number, default: 0 },
      status: {
        type: String,
        enum: ["Matched", "Variance", "Pending"],
        default: "Pending",
      },
      qcResult: {
        type: String,
        enum: ["Pending", "Pass", "Hold", "Fail", "Rejected"],
        default: "Pending",
      },
      qcNotes: { type: String, trim: true },
      receivedAt: { type: Date, default: Date.now },
    },

    peeling: {
      slipCode: { type: String, trim: true }, // e.g. CS-0001
      specSheet: { type: String, trim: true }, // e.g. CL-01 Head-on wash
      hall: { type: String, default: "Cleaning Hall A", trim: true },
      inputKg: { type: Number, min: 0 }, // defaults to receiving.plantScaleKg
      outputKg: { type: Number, min: 0 }, // weightAfterCleaningKg
      wastageKg: { type: Number, default: 0 },
      wastagePct: { type: Number, default: 0 },
      yieldPct: { type: Number, default: 0 },
      transferRequired: { type: Boolean, default: true },
      cleanedAt: { type: Date },
    },

    preProcessing: {
      slipCode: { type: String, trim: true }, // e.g. PP-0001
      treatment: {
        type: String,
        enum: [
          "Soak — phosphate",
          "Brine soak",
          "Ice-water wash",
          "Chlorinated wash",
        ],
        default: "Soak — phosphate",
      },
      room: { type: String, default: "Pre-process Room 1", trim: true },
      inputKg: { type: Number, min: 0 }, // defaults to peeling.outputKg
      outputKg: { type: Number, min: 0 }, // weightAfterTreatmentKg
      gainKg: { type: Number, default: 0 }, // can be positive (gain) or negative (loss)
      gainPct: { type: Number, default: 0 },
      processedAt: { type: Date },
    },

    gradingEntries: [
      {
        slipCode: { type: String, required: true, trim: true }, // e.g. GR-0001
        gradeCount: { type: String, required: true, trim: true }, // e.g. 26/30
        gradedKg: { type: Number, required: true, min: 0 },
        allocationType: {
          type: String,
          enum: ["OrderSlip", "FreeHoldStock"],
          default: "FreeHoldStock",
        },
        orderSlipId: { type: mongoose.Schema.Types.ObjectId, ref: "OrderSlip" },
        orderSlipCode: { type: String, trim: true }, // e.g. OS-0001 or "Free-hold stock"
        moreGradesToCome: { type: Boolean, default: false },
        gradedAt: { type: Date, default: Date.now },
      },
    ],
    grading: {
      totalGradedKg: { type: Number, default: 0 },
      remainingKg: { type: Number, default: 0 },
      completed: { type: Boolean, default: false },
      lastGradedAt: { type: Date },
    },
    freezing: {
      slipCode: { type: String, trim: true }, // e.g. FZ-0001
      freezingType: { type: String, default: "Plate freezing", trim: true },
      freezer: { type: String, default: "Plate Freezer 1", trim: true },
      frozenKg: { type: Number, min: 0 },
      coreTempC: { type: Number },
      tempCompliant: { type: Boolean, default: true },
      frozenAt: { type: Date },
    },
    packing: {
      slipCode: { type: String, trim: true }, // e.g. PK-0001
      labelCode: { type: String, trim: true }, // e.g. LB-0001
      packedKg: { type: Number, min: 0 },
      cartonKg: { type: Number, default: 10 },
      cartonsCount: { type: Number, default: 0 },
      productLabel: { type: String, trim: true }, // e.g. Vannamei 26/30 HLSO Block
      orderSlipCode: { type: String, trim: true }, // e.g. OS-0001 or Free-hold stock
      bestBefore: { type: Date },
      packedAt: { type: Date },
    },
    warehouse: {
      slipCode: { type: String, trim: true }, // e.g. WH-0001
      store: {
        type: String,
        enum: ["Store 1", "Store 2", "Store 3", "CH-01", "CH-02", "CH-03", "CH-04"],
        default: "Store 1",
      },
      stockCategory: {
        type: String,
        enum: ["Against order stock", "Excess stock", "Dead stock"],
        default: "Against order stock",
      },
      storedKg: { type: Number, min: 0 },
      cartonsCount: { type: Number, default: 0 },
      storedAt: { type: Date },
    },
    dispatch: {
      slipCode: { type: String, trim: true }, // e.g. DS-0001
      dispatchedKg: { type: Number, min: 0 },
      destination: { type: String, trim: true },
      dispatchedAt: { type: Date },
    },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

batchSchema.index({ tenantId: 1, batchCode: 1 }, { unique: true });
batchSchema.index({ tenantId: 1, slipCode: 1 }, { unique: true });
batchSchema.index(
  { tenantId: 1, "peeling.slipCode": 1 },
  { unique: true, sparse: true },
);
batchSchema.index(
  { tenantId: 1, "preProcessing.slipCode": 1 },
  { unique: true, sparse: true }
);
batchSchema.index(
  { tenantId: 1, "freezing.slipCode": 1 },
  { unique: true, sparse: true }
);
batchSchema.index(
  { tenantId: 1, "packing.slipCode": 1 },
  { unique: true, sparse: true }
);
batchSchema.index(
  { tenantId: 1, "warehouse.slipCode": 1 },
  { unique: true, sparse: true }
);

module.exports = mongoose.model("Batch", batchSchema);
