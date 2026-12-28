const Batch = require("../models/Batch");
const OrderSlip = require("../models/OrderSlip");
const { pushNotification } = require("./notificationController");

const makeNextCode = async (tenantId, path, prefix) => {
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const docs = await Batch.find({ tenantId, [path]: regex })
    .select(path)
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const parts = path.split(".");
    const code = parts.reduce((acc, key) => acc?.[key], doc) || "";
    const num = Number(String(code).slice(prefix.length + 1));
    if (num > maxNum) maxNum = num;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

// GET /api/batches/freezing-summary
const getFreezingSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const batches = await Batch.find({ tenantId })
      .populate("vendorId", "name centre")
      .sort({ updatedAt: -1 })
      .lean();

    const pendingBatches = batches.filter(
      (b) => b.currentZone === "Freezing" && !b.freezing?.slipCode,
    );

    const pendingArea = pendingBatches.map((b) => ({
      id: b._id,
      ref: b.batchCode,
      lotCode: b.lotCode || "",
      product: b.species,
      from: b.vendorId?.name || "Unknown",
      order: b.forOrderRef || "Stock",
      kg: b.grading?.totalGradedKg || b.preProcessing?.outputKg || 0,
      reason: "Awaiting freezing",
      action: "Enter slip",
    }));

    const frozenBatches = batches
      .filter((b) => b.freezing?.slipCode)
      .sort(
        (a, b) =>
          new Date(b.freezing.frozenAt || b.updatedAt) -
          new Date(a.freezing.frozenAt || a.updatedAt),
      );

    const totalFrozenKg = frozenBatches.reduce(
      (sum, b) => sum + Number(b.freezing?.frozenKg || 0),
      0,
    );

    return res.json({
      summary: {
        pendingCount: pendingArea.length,
        pendingKg: pendingArea.reduce((sum, item) => sum + (item.kg || 0), 0),
        slipsEntered: frozenBatches.length,
        frozenKg: totalFrozenKg,
      },
      pendingArea,
      slips: frozenBatches,
      recent: frozenBatches.slice(0, 10),
    });
  } catch (error) {
    return res
      .status(500)
      .json({
        message: "Failed to load freezing summary",
        error: error.message,
      });
  }
};

// PATCH /api/batches/:id/freezing
const saveFreezingSlip = async (req, res) => {
  try {
    const { freezingType, freezer, weightFrozenKg, coreTempC } = req.body;
    const frozenKg = Number(weightFrozenKg);
    const temp = Number(coreTempC);

    if (!frozenKg || frozenKg <= 0 || Number.isNaN(temp)) {
      return res
        .status(400)
        .json({ message: "weightFrozenKg and coreTempC are required" });
    }

    const batch = await Batch.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!batch) return res.status(404).json({ message: "Batch not found" });

    if (!batch.grading?.completed) {
      return res
        .status(400)
        .json({ message: "Batch must complete Grading before Freezing" });
    }

    const slipCode =
      batch.freezing?.slipCode ||
      (await makeNextCode(req.user.tenantId, "freezing.slipCode", "FZ"));
    const tempCompliant = temp <= -18;

    batch.freezing = {
      slipCode,
      freezingType: freezingType
        ? String(freezingType).trim()
        : "Plate freezing",
      freezer: freezer ? String(freezer).trim() : "Plate Freezer 1",
      frozenKg,
      coreTempC: temp,
      tempCompliant,
      frozenAt: new Date(),
    };
    batch.currentZone = "Packing";

    await batch.save();

    const notification = await pushNotification({
      req,
      eventKey: "FREEZING_SLIP_SAVED",
      title: `Freezing slip ${slipCode} saved`,
      message: `${batch.batchCode} frozen ${frozenKg} kg at ${temp}°C -> Packing`,
      module: "Freezing",
      zone: batch.currentZone,
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batch.batchCode,
      severity: tempCompliant ? "success" : "alert",
      meta: { slipCode, frozenKg, coreTempC: temp, tempCompliant },
    });

    return res.json({ batch, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to save freezing slip", error: error.message });
  }
};

// GET /api/batches/packing-summary
const getPackingSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const batches = await Batch.find({ tenantId })
      .populate("vendorId", "name centre")
      .sort({ updatedAt: -1 })
      .lean();

    const pendingBatches = batches.filter(
      (b) => b.currentZone === "Packing" && !b.packing?.slipCode,
    );

    const pendingArea = pendingBatches.map((b) => ({
      id: b._id,
      ref: b.batchCode,
      lotCode: b.lotCode || "",
      product: b.species,
      from: b.vendorId?.name || "Unknown",
      order: b.forOrderRef || "Stock",
      kg: b.freezing?.frozenKg || b.grading?.totalGradedKg || 0,
      reason: "Awaiting packing",
      action: "Enter slip",
    }));

    const packedBatches = batches
      .filter((b) => b.packing?.slipCode)
      .sort(
        (a, b) =>
          new Date(b.packing.packedAt || b.updatedAt) -
          new Date(a.packing.packedAt || a.updatedAt),
      );

    const totalCartons = packedBatches.reduce(
      (sum, b) => sum + Number(b.packing?.cartonsCount || 0),
      0,
    );
    const defaultCartonKg = packedBatches[0]?.packing?.cartonKg || 10;

    const labels = packedBatches.map((b) => ({
      labelCode: b.packing.labelCode,
      batchCode: b.batchCode,
      orderSlipCode: b.packing.orderSlipCode || "Free-hold stock",
      product: b.packing.productLabel || b.species,
      cartons: `${b.packing.cartonsCount} x ${b.packing.cartonKg} kg`,
      bestBefore: b.packing.bestBefore,
    }));

    return res.json({
      summary: {
        pendingCount: pendingArea.length,
        pendingKg: pendingArea.reduce((sum, item) => sum + (item.kg || 0), 0),
        slipsEntered: packedBatches.length,
        totalCartons,
        cartonKg: defaultCartonKg,
      },
      pendingArea,
      labels,
      slips: packedBatches,
      recent: packedBatches.slice(0, 10),
    });
  } catch (error) {
    return res
      .status(500)
      .json({
        message: "Failed to load packing summary",
        error: error.message,
      });
  }
};

// PATCH /api/batches/:id/packing
const savePackingSlip = async (req, res) => {
  try {
    const { packedKg, cartonKg = 10, shelfLifeMonths = 12 } = req.body;
    const kg = Number(packedKg);
    const perCarton = Number(cartonKg) > 0 ? Number(cartonKg) : 10;

    if (!kg || kg <= 0) {
      return res.status(400).json({ message: "positive packedKg is required" });
    }

    const batch = await Batch.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!batch) return res.status(404).json({ message: "Batch not found" });

    if (!batch.freezing?.slipCode) {
      return res
        .status(400)
        .json({ message: "Batch must complete Freezing before Packing" });
    }

    const [slipCode, labelCode] = await Promise.all([
      batch.packing?.slipCode ||
        makeNextCode(req.user.tenantId, "packing.slipCode", "PK"),
      batch.packing?.labelCode ||
        makeNextCode(req.user.tenantId, "packing.labelCode", "LB"),
    ]);

    const cartonsCount = Math.ceil(kg / perCarton);
    const firstGradeEntry = (batch.gradingEntries || [])[0];
    const orderSlipCode = firstGradeEntry?.orderSlipCode || "Free-hold stock";
    const gradeLabel = firstGradeEntry?.gradeCount
      ? ` ${firstGradeEntry.gradeCount}`
      : "";

    const bestBefore = new Date();
    bestBefore.setMonth(bestBefore.getMonth() + Number(shelfLifeMonths || 12));

    batch.packing = {
      slipCode,
      labelCode,
      packedKg: kg,
      cartonKg: perCarton,
      cartonsCount,
      productLabel: `${batch.species}${gradeLabel} HLSO Block`,
      orderSlipCode,
      bestBefore,
      packedAt: new Date(),
    };
    batch.currentZone = "Warehouse";

    await batch.save();

    if (firstGradeEntry?.orderSlipId) {
      const slip = await OrderSlip.findById(firstGradeEntry.orderSlipId);
      if (slip) {
        slip.packedKg = Number((Number(slip.packedKg || 0) + kg).toFixed(2));
        await slip.save();
      }
    }

    const notification = await pushNotification({
      req,
      eventKey: "PACKING_SLIP_SAVED",
      title: `Packing slip ${slipCode} saved`,
      message: `${batch.batchCode} packed ${kg} kg (${cartonsCount} cartons, label ${labelCode}) -> Warehouse`,
      module: "Packing",
      zone: batch.currentZone,
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batch.batchCode,
      severity: "success",
      meta: { slipCode, labelCode, packedKg: kg, cartonsCount },
    });

    return res.json({ batch, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to save packing slip", error: error.message });
  }
};

module.exports = {
  getFreezingSummary,
  saveFreezingSlip,
  getPackingSummary,
  savePackingSlip,
};
