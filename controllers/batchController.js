const Batch = require("../models/Batch");
const PurchaseLot = require("../models/PurchaseLot");
const VendorSlip = require("../models/VendorSlip");
const { pushNotification } = require("./notificationController");

const makeNextCode = async (tenantId, field, prefix) => {
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const docs = await Batch.find({ tenantId, [field]: regex })
    .select(field)
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const num = Number(String(doc[field]).slice(prefix.length + 1));
    if (num > maxNum) maxNum = num;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

/================== RECEIVING ==================/;

// POST /api/batches/receiving
const createReceivingSlip = async (req, res) => {
  try {
    const {
      vendorId,
      purchaseLotId,
      forOrderRef,
      species,
      vendorSlipNo,
      vendorSlipKg,
      plantScaleKg,
      landingBay,
      premises,
    } = req.body;

    if (!species || vendorSlipKg === undefined || plantScaleKg === undefined) {
      return res.status(400).json({
        message: "species, vendorSlipKg, and plantScaleKg are required",
      });
    }

    let resolvedVendorId = vendorId;
    let resolvedLotCode = "";

    if (purchaseLotId) {
      const lot = await PurchaseLot.findOne({
        _id: purchaseLotId,
        tenantId: req.user.tenantId,
      })
        .select("vendorId lotCode")
        .lean();

      if (!lot) {
        return res.status(404).json({ message: "Purchase lot not found" });
      }
      resolvedVendorId = resolvedVendorId || lot.vendorId;
      resolvedLotCode = lot.lotCode || "";
    }

    const vendorKg = Number(vendorSlipKg);
    const plantKg = Number(plantScaleKg);
    const varianceKg = Number((plantKg - vendorKg).toFixed(2));
    const variancePct =
      vendorKg > 0 ? Number(((varianceKg / vendorKg) * 100).toFixed(2)) : 0;
    const status = Math.abs(variancePct) <= 1 ? "Matched" : "Variance";

    const [slipCode, batchCode] = await Promise.all([
      makeNextCode(req.user.tenantId, "slipCode", "RS"),
      makeNextCode(req.user.tenantId, "batchCode", "BTH"),
    ]);

    const batch = await Batch.create({
      tenantId: req.user.tenantId,
      facilityId: req.user.facilityId || "PLANT-01",
      premises: premises || "Premises 1 - Main plant",
      slipCode,
      batchCode,
      vendorId: resolvedVendorId || undefined,
      purchaseLotId: purchaseLotId || undefined,
      lotCode: resolvedLotCode,
      forOrderRef: forOrderRef ? String(forOrderRef).trim() : "Stock",
      species: String(species).trim(),
      currentZone: "Receiving",
      receiving: {
        vendorSlipNo: vendorSlipNo
          ? String(vendorSlipNo).trim().toUpperCase()
          : "",
        landingBay: landingBay || "Landing Bay 1",
        vendorSlipKg: vendorKg,
        plantScaleKg: plantKg,
        varianceKg,
        variancePct,
        status,
      },
      createdBy: req.user.id,
    });

    let linkedVendorSlip = null;
    if (purchaseLotId) {
      linkedVendorSlip = await VendorSlip.findOneAndUpdate(
        {
          tenantId: req.user.tenantId,
          purchaseLotId,
        },
        { $set: { batchCode } },
        { new: true }
      );
    }

    const notification = await pushNotification({
      req,
      eventKey: "RECEIVING_SLIP_CREATED",
      title: `Receiving slip ${slipCode} saved`,
      message: `${batchCode} (${species}) weighed ${plantKg} kg vs ${vendorKg} kg (${status})`,
      module: "Receiving",
      zone: "Receiving",
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batchCode,
      severity: status === "Variance" ? "warning" : "success",
      meta: { slipCode, varianceKg, variancePct },
    });

    return res.status(201).json({ batch, notification });
  } catch (error) {
    const code = error.code === 11000 ? 409 : 400;
    return res
      .status(code)
      .json({ message: "Failed to save receiving slip", error: error.message });
  }
};

// GET /api/batches/receiving-summary
// GET /api/batches/receiving-summary
const getReceivingSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;

    // 1. All batches in Receiving (or with receiving slips)
    const batches = await Batch.find({ tenantId })
      .populate("vendorId", "name centre")
      .sort({ createdAt: -1 })
      .lean();

    const receivedLotIds = new Set(
      batches
        .filter((b) => b.purchaseLotId)
        .map((b) => String(b.purchaseLotId)),
    );

    // 2. PurchaseLots not yet received into any Batch
    const allLots = await PurchaseLot.find({ tenantId })
      .populate("vendorId", "name centre")
      .sort({ purchaseDate: -1 })
      .lean();

    const unreceivedLots = allLots
      .filter((lot) => !receivedLotIds.has(String(lot._id)))
      .map((lot) => ({
        type: "PurchaseLot",
        id: lot._id,
        ref: lot.lotCode,
        product: lot.product,
        from: lot.vendorId?.name || "Unknown",
        order: "Stock",
        kg: lot.quantityKg,
        reason: `Weight pending · ${lot.purchaseDate}`,
        action: "Weigh now",
      }));

    // 3. Batches still needing action in Receiving (Pending / Hold / Fail / Rejected)
    const actionBatches = batches
      .filter(
        (b) =>
          b.currentZone === "Receiving" && b.receiving?.qcResult !== "Pass",
      )
      .map((b) => ({
        type: "Batch",
        id: b._id,
        ref: b.batchCode,
        product: b.species,
        from: b.vendorId?.name || "Unknown",
        order: b.forOrderRef || "Stock",
        kg: b.receiving?.plantScaleKg || 0,
        reason:
          b.receiving?.qcResult === "Rejected"
            ? "Rejected — return to vendor"
            : `QC ${b.receiving?.qcResult}`,
        action: "Action",
      }));

    const pendingArea = [...unreceivedLots, ...actionBatches];
    const pendingKg = pendingArea.reduce(
      (sum, item) => sum + (item.kg || 0),
      0,
    );

    // 4. Slips & variance metrics (all saved receiving slips)
    const receivingSlips = batches.filter((b) => b.slipCode);
    const avgVariancePct =
      receivingSlips.length > 0
        ? Number(
            (
              receivingSlips.reduce(
                (sum, b) => sum + (b.receiving?.variancePct || 0),
                0,
              ) / receivingSlips.length
            ).toFixed(2),
          )
        : 0;

    return res.json({
      summary: {
        pendingCount: pendingArea.length,
        pendingKg,
        slipsEntered: receivingSlips.length,
        avgVariancePct,
      },
      pendingArea,
      slips: receivingSlips,
      recent: receivingSlips.slice(0, 5),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to load receiving summary",
      error: error.message,
    });
  }
};

// PATCH /api/batches/:id/landing-qc
const updateLandingQc = async (req, res) => {
  try {
    const { qcResult, qcNotes } = req.body;
    if (!["Pending", "Pass", "Hold", "Fail", "Rejected"].includes(qcResult)) {
      return res.status(400).json({ message: "Invalid qcResult" });
    }

    const batch = await Batch.findOneAndUpdate(
      { _id: req.params.id, tenantId: req.user.tenantId },
      {
        $set: {
          "receiving.qcResult": qcResult,
          "receiving.qcNotes": qcNotes ? String(qcNotes).trim() : "",
        },
      },
      { new: true, runValidators: true },
    );

    if (!batch) return res.status(404).json({ message: "Batch not found" });
    const notification = await pushNotification({
      req,
      eventKey: "LANDING_QC_UPDATED",
      title: `Landing QC: ${qcResult}`,
      message: `${batch.batchCode} (${batch.species}) marked ${qcResult}`,
      module: "Receiving",
      zone: batch.currentZone,
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batch.batchCode,
      severity: qcResult === "Pass" ? "success" : "alert",
      meta: { qcResult, qcNotes: batch.receiving.qcNotes },
    });
    return res.json({ batch, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Landing QC update failed", error: error.message });
  }
};



/================== PEELING AND CLEANING ==================/;

const makeNextPeelingCode = async (tenantId) => {
  const prefix = "CS";
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const docs = await Batch.find({ tenantId, "peeling.slipCode": regex })
    .select("peeling.slipCode")
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const code = doc.peeling?.slipCode || "";
    const num = Number(code.slice(prefix.length + 1));
    if (num > maxNum) maxNum = num;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

// GET /api/batches/peeling-summary
const getPeelingSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;

    const batches = await Batch.find({ tenantId })
      .populate("vendorId", "name centre")
      .sort({ updatedAt: -1 })
      .lean();

    // QC passed in Receiving, not yet cleaned
    const pendingBatches = batches.filter(
      (b) => b.currentZone === "Receiving" && b.receiving?.qcResult === "Pass",
    );

    const pendingArea = pendingBatches.map((b) => ({
      id: b._id,
      ref: b.batchCode,
      lotCode: b.lotCode || "",
      product: b.species,
      from: b.vendorId?.name || "Unknown",
      order: b.forOrderRef || "Stock",
      kg: b.receiving?.plantScaleKg || 0,
      reason: "Awaiting cleaning",
      action: "Enter slip",
    }));

    const pendingKg = pendingArea.reduce(
      (sum, item) => sum + (item.kg || 0),
      0,
    );

    // Batches that already have a cleaning slip
    const cleanedBatches = batches
      .filter((b) => b.peeling?.slipCode)
      .sort(
        (a, b) =>
          new Date(b.peeling.cleanedAt || b.updatedAt) -
          new Date(a.peeling.cleanedAt || a.updatedAt),
      );

    const avgWastagePct =
      cleanedBatches.length > 0
        ? Number(
            (
              cleanedBatches.reduce(
                (sum, b) => sum + (b.peeling?.wastagePct || 0),
                0,
              ) / cleanedBatches.length
            ).toFixed(2),
          )
        : 0;

    return res.json({
      summary: {
        pendingCount: pendingArea.length,
        pendingKg,
        slipsEntered: cleanedBatches.length,
        avgWastagePct,
      },
      pendingArea,
      slips: cleanedBatches,
      recent: cleanedBatches.slice(0, 10),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to load peeling summary",
      error: error.message,
    });
  }
};

// PATCH /api/batches/:id/peeling
const savePeelingSlip = async (req, res) => {
  try {
    const { specSheet, weightAfterCleaningKg, hall, transferRequired } =
      req.body;

    if (
      weightAfterCleaningKg === undefined ||
      Number(weightAfterCleaningKg) < 0
    ) {
      return res.status(400).json({
        message: "weightAfterCleaningKg must be a non-negative number",
      });
    }

    const batch = await Batch.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });

    if (!batch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    if (batch.receiving?.qcResult !== "Pass") {
      return res.status(400).json({
        message: "Batch must pass Landing QC before entering peeling/cleaning",
      });
    }

    const inputKg = Number(batch.receiving?.plantScaleKg || 0);
    const outputKg = Number(weightAfterCleaningKg);

    if (outputKg > inputKg) {
      return res.status(400).json({
        message: "weightAfterCleaningKg cannot exceed plantScaleKg",
      });
    }

    const wastageKg = Number((inputKg - outputKg).toFixed(2));
    const wastagePct =
      inputKg > 0 ? Number(((wastageKg / inputKg) * 100).toFixed(2)) : 0;
    const yieldPct =
      inputKg > 0 ? Number(((outputKg / inputKg) * 100).toFixed(2)) : 0;

    const slipCode =
      batch.peeling?.slipCode || (await makeNextPeelingCode(req.user.tenantId));

    batch.peeling = {
      slipCode,
      specSheet: specSheet ? String(specSheet).trim() : "CL-01 Head-on wash",
      hall: hall ? String(hall).trim() : "Cleaning Hall A",
      inputKg,
      outputKg,
      wastageKg,
      wastagePct,
      yieldPct,
      transferRequired:
        transferRequired !== undefined ? Boolean(transferRequired) : true,
      cleanedAt: new Date(),
    };
    batch.currentZone = "PreProcessing";

    await batch.save();
    const notification = await pushNotification({
      req,
      eventKey: "PEELING_SLIP_SAVED",
      title: `Cleaning slip ${slipCode} saved`,
      message: `${batch.batchCode} cleaned ${outputKg} kg (wastage ${wastagePct}%) -> PreProcessing`,
      module: "Peeling",
      zone: batch.currentZone,
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batch.batchCode,
      severity: wastagePct > 10 ? "warning" : "success",
      meta: { slipCode, inputKg, outputKg, wastageKg, wastagePct },
    });
    return res.json({ batch, notification });
  } catch (error) {
    const code = error.code === 11000 ? 409 : 400;
    return res
      .status(code)
      .json({ message: "Failed to save peeling slip", error: error.message });
  }
};



/===================PRE-PROCESSING=====================/

const makeNextPrepCode = async (tenantId) => {
  const prefix = "PP";
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const docs = await Batch.find({ tenantId, "preProcessing.slipCode": regex })
    .select("preProcessing.slipCode")
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const code = doc.preProcessing?.slipCode || "";
    const num = Number(code.slice(prefix.length + 1));
    if (num > maxNum) maxNum = num;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

// GET /api/batches/prep-summary
const getPrepSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;

    const batches = await Batch.find({ tenantId })
      .populate("vendorId", "name centre")
      .sort({ updatedAt: -1 })
      .lean();

    // Finished peeling, waiting for pre-processing
    const pendingBatches = batches.filter(
      (b) => b.currentZone === "PreProcessing" && !b.preProcessing?.slipCode
    );

    const pendingArea = pendingBatches.map((b) => ({
      id: b._id,
      ref: b.batchCode,
      lotCode: b.lotCode || "",
      product: b.species,
      from: b.vendorId?.name || "Unknown",
      order: b.forOrderRef || "Stock",
      kg: b.peeling?.outputKg || b.receiving?.plantScaleKg || 0,
      reason: "Awaiting pre-processing",
      action: "Enter slip",
    }));

    const pendingKg = pendingArea.reduce((sum, item) => sum + (item.kg || 0), 0);

    // Batches that already have a pre-processing slip
    const processedBatches = batches
      .filter((b) => b.preProcessing?.slipCode)
      .sort(
        (a, b) =>
          new Date(b.preProcessing.processedAt || b.updatedAt) -
          new Date(a.preProcessing.processedAt || a.updatedAt)
      );

    const avgGainPct =
      processedBatches.length > 0
        ? Number(
            (
              processedBatches.reduce(
                (sum, b) => sum + (b.preProcessing?.gainPct || 0),
                0
              ) / processedBatches.length
            ).toFixed(2)
          )
        : 0;

    return res.json({
      summary: {
        pendingCount: pendingArea.length,
        pendingKg,
        slipsEntered: processedBatches.length,
        avgGainPct,
      },
      pendingArea,
      slips: processedBatches,
      recent: processedBatches.slice(0, 10),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to load pre-processing summary",
      error: error.message,
    });
  }
};

// PATCH /api/batches/:id/prep
const savePrepSlip = async (req, res) => {
  try {
    const { treatment, weightAfterTreatmentKg, room } = req.body;

    if (
      weightAfterTreatmentKg === undefined ||
      Number(weightAfterTreatmentKg) < 0
    ) {
      return res.status(400).json({
        message: "weightAfterTreatmentKg must be a non-negative number",
      });
    }

    const batch = await Batch.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });

    if (!batch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    if (!batch.peeling?.slipCode) {
      return res.status(400).json({
        message: "Batch must complete Peeling / Cleaning before pre-processing",
      });
    }

    const inputKg = Number(
      batch.peeling?.outputKg || batch.receiving?.plantScaleKg || 0
    );
    const outputKg = Number(weightAfterTreatmentKg);
    const gainKg = Number((outputKg - inputKg).toFixed(2));
    const gainPct =
      inputKg > 0 ? Number(((gainKg / inputKg) * 100).toFixed(2)) : 0;

    const slipCode =
      batch.preProcessing?.slipCode ||
      (await makeNextPrepCode(req.user.tenantId));

    batch.preProcessing = {
      slipCode,
      treatment: treatment || "Soak — phosphate",
      room: room ? String(room).trim() : "Pre-process Room 1",
      inputKg,
      outputKg,
      gainKg,
      gainPct,
      processedAt: new Date(),
    };
    batch.currentZone = "Grading";

    await batch.save();

    const notification = await pushNotification({
      req,
      eventKey: "PREP_SLIP_SAVED",
      title: `Pre-processing slip ${slipCode} saved`,
      message: `${batch.batchCode} treated (${batch.preProcessing.treatment}) · ${outputKg} kg (gain ${gainKg} kg / ${gainPct}%) -> Grading`,
      module: "PreProcessing",
      zone: batch.currentZone,
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batch.batchCode,
      severity: "success",
      meta: { slipCode, inputKg, outputKg, gainKg, gainPct },
    });

    return res.json({ batch, notification });
  } catch (error) {
    const code = error.code === 11000 ? 409 : 400;
    return res.status(code).json({
      message: "Failed to save pre-processing slip",
      error: error.message,
    });
  }
};


module.exports = {
  createReceivingSlip,
  getReceivingSummary,
  updateLandingQc,
  getPeelingSummary,
  savePeelingSlip,
  getPrepSummary,
  savePrepSlip
};
