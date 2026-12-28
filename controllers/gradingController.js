const Batch = require("../models/Batch");
const OrderSlip = require("../models/OrderSlip");
const { pushNotification } = require("./notificationController");

const makeNextOrderSlipCode = async (tenantId) => {
  const prefix = "OS";
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const docs = await OrderSlip.find({ tenantId, slipCode: regex })
    .select("slipCode")
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const num = Number(String(doc.slipCode).slice(prefix.length + 1));
    if (num > maxNum) maxNum = num;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

const makeNextOrderRef = async (tenantId) => {
  const prefix = "ORD";
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const docs = await OrderSlip.find({ tenantId, orderRef: regex })
    .select("orderRef")
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const num = Number(String(doc.orderRef).slice(prefix.length + 1));
    if (num > maxNum) maxNum = num;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

const makeNextGradeSlipCode = async (tenantId) => {
  const prefix = "GR";
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const batches = await Batch.find({
    tenantId,
    "gradingEntries.slipCode": regex,
  })
    .select("gradingEntries.slipCode")
    .lean();

  let maxNum = 0;
  for (const b of batches) {
    for (const entry of b.gradingEntries || []) {
      if (regex.test(entry.slipCode)) {
        const num = Number(entry.slipCode.slice(prefix.length + 1));
        if (num > maxNum) maxNum = num;
      }
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

// POST /api/batches/order-slips
const createOrderSlip = async (req, res) => {
  try {
    const {
      customerName,
      species,
      grade,
      frozenForm,
      packSpec,
      requiredKg,
    } = req.body;

    if (!customerName || !species || !grade || !requiredKg) {
      return res.status(400).json({
        message: "customerName, species, grade, and requiredKg are required",
      });
    }

    const [slipCode, orderRef] = await Promise.all([
      makeNextOrderSlipCode(req.user.tenantId),
      makeNextOrderRef(req.user.tenantId),
    ]);

    const orderSlip = await OrderSlip.create({
      tenantId: req.user.tenantId,
      facilityId: req.user.facilityId || "PLANT-01",
      slipCode,
      orderRef,
      customerName: String(customerName).trim(),
      species: String(species).trim(),
      grade: String(grade).trim(),
      frozenForm: frozenForm ? String(frozenForm).trim() : "HLSO Block",
      packSpec: packSpec ? String(packSpec).trim() : "Customer spec · 10 kg",
      requiredKg: Number(requiredKg),
    });

    const notification = await pushNotification({
      req,
      eventKey: "ORDER_SLIP_CREATED",
      title: `Order slip ${slipCode} created`,
      message: `${orderRef} (${orderSlip.customerName}) · ${orderSlip.species} ${orderSlip.grade} · ${orderSlip.requiredKg} kg`,
      module: "Grading",
      zone: "Grading",
      entityType: "OrderSlip",
      entityId: orderSlip._id,
      entityCode: slipCode,
      severity: "info",
    });

    return res.status(201).json({ orderSlip, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to create order slip", error: error.message });
  }
};

// GET /api/batches/order-slips
const getOrderSlips = async (req, res) => {
  try {
    const filter = { tenantId: req.user.tenantId };
    if (req.query.status) {
      filter.status = req.query.status;
    }

    const orderSlips = await OrderSlip.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    return res.json({ orderSlips });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load order slips", error: error.message });
  }
};

// GET /api/batches/grading-summary
const getGradingSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;

    const [batches, orderSlips] = await Promise.all([
      Batch.find({ tenantId })
        .populate("vendorId", "name centre")
        .sort({ updatedAt: -1 })
        .lean(),
      OrderSlip.find({ tenantId }).sort({ createdAt: -1 }).lean(),
    ]);

    const pendingBatches = batches.filter(
      (b) => b.currentZone === "Grading" && !b.grading?.completed,
    );

    const pendingArea = pendingBatches.map((b) => ({
      id: b._id,
      ref: b.batchCode,
      lotCode: b.lotCode || "",
      product: b.species,
      from: b.vendorId?.name || "Unknown",
      order: b.forOrderRef || "Stock",
      kg:
        b.grading?.remainingKg ??
        b.preProcessing?.outputKg ??
        b.peeling?.outputKg ??
        0,
      reason:
        (b.gradingEntries || []).length > 0
          ? "More grades remaining"
          : "Awaiting grading",
      action: "Enter slip",
    }));

    const pendingKg = pendingArea.reduce(
      (sum, item) => sum + (item.kg || 0),
      0,
    );

    // Flatten GR-xxxx slips for Recent slips table
    const recentSlips = [];
    let gradedOrderKg = 0;

    for (const b of batches) {
      for (const entry of b.gradingEntries || []) {
        if (entry.allocationType === "OrderSlip") {
          gradedOrderKg += Number(entry.gradedKg || 0);
        }
        recentSlips.push({
          slipCode: entry.slipCode,
          batchId: b._id,
          batchCode: b.batchCode,
          lotCode: b.lotCode || "",
          species: b.species,
          gradeCount: entry.gradeCount,
          gradedKg: entry.gradedKg,
          allocation: entry.orderSlipCode || "Free-hold stock",
          gradedAt: entry.gradedAt,
        });
      }
    }

    recentSlips.sort((a, b) => new Date(b.gradedAt) - new Date(a.gradedAt));

    return res.json({
      summary: {
        pendingCount: pendingArea.length,
        pendingKg,
        slipsEntered: recentSlips.length,
        gradedVsOrderKg: gradedOrderKg,
      },
      pendingArea,
      orderSlips,
      recent: recentSlips.slice(0, 10),
    });
  } catch (error) {
    return res
      .status(500)
      .json({
        message: "Failed to load grading summary",
        error: error.message,
      });
  }
};

// PATCH /api/batches/:id/grading
const saveGradingSlip = async (req, res) => {
  try {
    const {
      gradeCount,
      gradedKg,
      orderSlipId, // optional; omit or pass "Free-hold stock" for stock
      moreGradesToCome = false,
    } = req.body;

    const kg = Number(gradedKg);
    if (!gradeCount || !kg || kg <= 0) {
      return res
        .status(400)
        .json({ message: "gradeCount and positive gradedKg are required" });
    }

    const batch = await Batch.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!batch) return res.status(404).json({ message: "Batch not found" });

    if (!batch.preProcessing?.slipCode) {
      return res
        .status(400)
        .json({ message: "Batch must finish Pre-processing before Grading" });
    }

    const baseKg = Number(
      batch.preProcessing.outputKg || batch.peeling?.outputKg || 0,
    );
    const alreadyGraded = Number(batch.grading?.totalGradedKg || 0);
    const newTotalGraded = Number((alreadyGraded + kg).toFixed(2));

    if (newTotalGraded > baseKg) {
      return res.status(400).json({
        message: `Total graded (${newTotalGraded} kg) exceeds pre-processed weight (${baseKg} kg)`,
      });
    }

    let allocationType = "FreeHoldStock";
    let resolvedOrderSlipId = undefined;
    let orderSlipCode = "Free-hold stock";

    if (orderSlipId && orderSlipId !== "Free-hold stock") {
      const slip = await OrderSlip.findOne({
        _id: orderSlipId,
        tenantId: req.user.tenantId,
      });
      if (!slip)
        return res.status(404).json({ message: "Order slip not found" });

      allocationType = "OrderSlip";
      resolvedOrderSlipId = slip._id;
      orderSlipCode = slip.slipCode;

      slip.gradedKg = Number((Number(slip.gradedKg || 0) + kg).toFixed(2));
      slip.status =
        slip.gradedKg >= slip.requiredKg ? "Fulfilled" : "Partially Graded";
      await slip.save();
    }

    const slipCode = await makeNextGradeSlipCode(req.user.tenantId);
    const remainingKg = Number((baseKg - newTotalGraded).toFixed(2));
    const isMore = Boolean(moreGradesToCome);

    batch.gradingEntries.push({
      slipCode,
      gradeCount: String(gradeCount).trim(),
      gradedKg: kg,
      allocationType,
      orderSlipId: resolvedOrderSlipId,
      orderSlipCode,
      moreGradesToCome: isMore,
      gradedAt: new Date(),
    });

    batch.grading = {
      totalGradedKg: newTotalGraded,
      remainingKg,
      completed: !isMore,
      lastGradedAt: new Date(),
    };

    if (!isMore) {
      batch.currentZone = "Freezing";
    }

    await batch.save();

    const notification = await pushNotification({
      req,
      eventKey: "GRADING_SLIP_SAVED",
      title: `Grading slip ${slipCode} saved`,
      message: `${batch.batchCode} graded ${gradeCount} · ${kg} kg -> ${orderSlipCode}${!isMore ? " (moved to Freezing)" : ""}`,
      module: "Grading",
      zone: batch.currentZone,
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batch.batchCode,
      severity: "success",
      meta: {
        slipCode,
        gradeCount,
        gradedKg: kg,
        orderSlipCode,
        moreGradesToCome: isMore,
      },
    });

    return res.json({ batch, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to save grading slip", error: error.message });
  }
};

module.exports = {
  createOrderSlip,
  getOrderSlips,
  getGradingSummary,
  saveGradingSlip,
};
