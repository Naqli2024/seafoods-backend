const GatePass = require("../models/GatePass");
const VisitorLog = require("../models/VisitorLog");
const { pushNotification } = require("./notificationController");

const makeNextPassCode = async (tenantId) => {
  const docs = await GatePass.find({ tenantId }).select("passCode").lean();
  let maxNum = 0;
  for (const doc of docs) {
    const match = /^GP-(\d+)$/.exec(doc.passCode || "");
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `GP-${String(maxNum + 1).padStart(4, "0")}`;
};

// GET /api/gate-pass/summary
const getGatePassSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [passes, visitors] = await Promise.all([
      GatePass.find({ tenantId }).sort({ loggedAt: -1 }).lean(),
      VisitorLog.find({ tenantId }).sort({ inTime: -1 }).lean(),
    ]);

    const todayPasses = passes.filter((p) => new Date(p.loggedAt) >= todayStart);
    const vehicleInCount = todayPasses.filter((p) => p.direction === "IN").length;
    const vehicleOutCount = todayPasses.filter((p) => p.direction === "OUT").length;
    const materialOutKg = todayPasses
      .filter((p) => p.direction === "OUT")
      .reduce((sum, p) => sum + Number(p.materialKg || 0), 0);

    const returnableOpenCount = passes.filter(
      (p) => p.isReturnable && p.status === "Return Pending"
    ).length;

    const visitorsToday = visitors.filter((v) => new Date(v.inTime) >= todayStart);
    const visitorsInsideCount = visitors.filter((v) => v.status === "Inside").length;

    return res.json({
      summary: {
        visitorsToday: visitorsToday.length,
        visitorsInsideCount,
        vehicleMovementsToday: todayPasses.length,
        vehicleInCount,
        vehicleOutCount,
        materialOutMt: Number((materialOutKg / 1000).toFixed(2)),
        returnableOpenCount,
      },
      gatePasses: passes,
      visitors,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to load gate pass summary",
      error: error.message,
    });
  }
};

// POST /api/gate-pass
const createGatePass = async (req, res) => {
  try {
    const {
      vehicleNo,
      driverName,
      purpose,
      direction,
      isReturnable = false,
      materialKg = 0,
      linkedBatchCode = "",
      linkedOrderCode = "",
    } = req.body;

    if (!vehicleNo || !driverName || !purpose || !["IN", "OUT"].includes(direction)) {
      return res.status(400).json({
        message: "vehicleNo, driverName, purpose, and direction (IN/OUT) are required",
      });
    }

    const passCode = await makeNextPassCode(req.user.tenantId);
    let status = direction === "OUT" ? "Exited" : "Entered";
    if (isReturnable && direction === "IN") status = "Return Pending";

    const gatePass = await GatePass.create({
      tenantId: req.user.tenantId,
      facilityId: req.user.facilityId || "PLANT-01",
      passCode,
      vehicleNo: String(vehicleNo).trim().toUpperCase(),
      driverName: String(driverName).trim(),
      purpose: String(purpose).trim(),
      direction,
      status,
      isReturnable: Boolean(isReturnable),
      materialKg: Number(materialKg || 0),
      linkedBatchCode: String(linkedBatchCode || "").trim(),
      linkedOrderCode: String(linkedOrderCode || "").trim(),
      exitedAt: direction === "OUT" ? new Date() : undefined,
      createdBy: req.user._id,
    });

    const notification = await pushNotification({
      req,
      eventKey: "GATE_PASS_CREATED",
      title: `Gate pass ${passCode} (${direction})`,
      message: `${gatePass.vehicleNo} · ${gatePass.purpose}`,
      module: "Security",
      zone: "Dispatch",
      entityType: "GatePass",
      entityId: gatePass._id,
      entityCode: passCode,
      severity: "info",
    });

    return res.status(201).json({ gatePass, notification });
  } catch (error) {
    return res.status(400).json({
      message: "Failed to create gate pass",
      error: error.message,
    });
  }
};

// PATCH /api/gate-pass/:id/status
const updateGatePassStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const gatePass = await GatePass.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!gatePass) return res.status(404).json({ message: "Gate pass not found" });

    gatePass.status = status;
    if (status === "Exited" || status === "Returned") {
      gatePass.exitedAt = new Date();
    }
    await gatePass.save();

    return res.json({ gatePass });
  } catch (error) {
    return res.status(400).json({
      message: "Failed to update gate pass status",
      error: error.message,
    });
  }
};

// POST /api/gate-pass/visitors
const logVisitor = async (req, res) => {
  try {
    const { name, mobile, purpose } = req.body;
    if (!name || !mobile || !purpose) {
      return res.status(400).json({ message: "name, mobile, and purpose are required" });
    }

    const visitor = await VisitorLog.create({
      tenantId: req.user.tenantId,
      facilityId: req.user.facilityId || "PLANT-01",
      name: String(name).trim(),
      mobile: String(mobile).trim(),
      purpose: String(purpose).trim(),
      status: "Inside",
      createdBy: req.user._id,
    });

    return res.status(201).json({ visitor });
  } catch (error) {
    return res.status(400).json({
      message: "Failed to log visitor",
      error: error.message,
    });
  }
};

// PATCH /api/gate-pass/visitors/:id/checkout
const checkoutVisitor = async (req, res) => {
  try {
    const visitor = await VisitorLog.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!visitor) return res.status(404).json({ message: "Visitor not found" });

    visitor.status = "Exited";
    visitor.outTime = new Date();
    await visitor.save();

    return res.json({ visitor });
  } catch (error) {
    return res.status(400).json({
      message: "Failed to check out visitor",
      error: error.message,
    });
  }
};

module.exports = {
  getGatePassSummary,
  createGatePass,
  updateGatePassStatus,
  logVisitor,
  checkoutVisitor,
};