const Batch = require("../models/Batch");
const ColdChamber = require("../models/ColdChamber");
const { pushNotification } = require("./notificationController");

const makeNextWarehouseCode = async (tenantId) => {
  const prefix = "WH";
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const docs = await Batch.find({ tenantId, "warehouse.slipCode": regex })
    .select("warehouse.slipCode")
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const code = doc.warehouse?.slipCode || "";
    const num = Number(code.slice(prefix.length + 1));
    if (num > maxNum) maxNum = num;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

const makeNextDispatchCode = async (tenantId) => {
  const prefix = "DS";
  const regex = new RegExp(`^${prefix}-\\d+$`);
  const docs = await Batch.find({ tenantId, "dispatch.slipCode": regex })
    .select("dispatch.slipCode")
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const code = doc.dispatch?.slipCode || "";
    const num = Number(code.slice(prefix.length + 1));
    if (num > maxNum) maxNum = num;
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
};

// GET /api/batches/warehouse-summary
const getWarehouseSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const batches = await Batch.find({ tenantId })
      .populate("vendorId", "name centre")
      .sort({ updatedAt: -1 })
      .lean();

    const pendingBatches = batches.filter(
      (b) => b.currentZone === "Warehouse" && !b.warehouse?.slipCode,
    );

    const pendingArea = pendingBatches.map((b) => ({
      id: b._id,
      ref: b.batchCode,
      lotCode: b.lotCode || "",
      product: b.packing?.productLabel || b.species,
      from: `${b.vendorId?.name || "Unknown"} · ${b.packing?.orderSlipCode || "Stock"}`,
      kg: b.packing?.packedKg || b.freezing?.frozenKg || 0,
      reason: "Putaway pending",
      action: "Enter slip",
    }));

    const stockedBatches = batches.filter((b) => b.warehouse?.slipCode);
    const stockInWarehouseKg = stockedBatches
      .filter((b) => b.currentZone === "Warehouse")
      .reduce((sum, b) => sum + Number(b.warehouse?.storedKg || 0), 0);

    const stockByStore = stockedBatches
      .filter((b) => b.currentZone === "Warehouse")
      .map((b) => ({
        batchId: b._id,
        store: b.warehouse.store,
        lot: b.batchCode,
        product: b.packing?.productLabel || b.species,
        orderSlip: b.packing?.orderSlipCode || "Free-hold stock",
        category: b.warehouse.stockCategory,
        kg: b.warehouse.storedKg,
        cartons: b.warehouse.cartonsCount,
      }));

    const recent = stockedBatches
      .sort(
        (a, b) =>
          new Date(b.warehouse.storedAt || b.updatedAt) -
          new Date(a.warehouse.storedAt || a.updatedAt),
      )
      .slice(0, 10);

    return res.json({
      summary: {
        pendingCount: pendingArea.length,
        pendingKg: pendingArea.reduce((sum, item) => sum + (item.kg || 0), 0),
        slipsEntered: stockedBatches.length,
        stockInWarehouseKg,
      },
      pendingArea,
      stockByStore,
      recent,
    });
  } catch (error) {
    return res
      .status(500)
      .json({
        message: "Failed to load warehouse summary",
        error: error.message,
      });
  }
};

// PATCH /api/batches/:id/putaway
const savePutawaySlip = async (req, res) => {
  try {
    const { store = "Store 1", stockCategory = "Against order stock" } =
      req.body;
    const batch = await Batch.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!batch) return res.status(404).json({ message: "Batch not found" });

    if (!batch.packing?.slipCode) {
      return res
        .status(400)
        .json({
          message: "Batch must finish Packing before warehouse putaway",
        });
    }

    const slipCode =
      batch.warehouse?.slipCode ||
      (await makeNextWarehouseCode(req.user.tenantId));
    const storedKg = Number(batch.packing.packedKg || 0);
    const cartonsCount = Number(batch.packing.cartonsCount || 0);

    batch.warehouse = {
      slipCode,
      store,
      stockCategory,
      storedKg,
      cartonsCount,
      storedAt: new Date(),
    };
    await batch.save();

    const notification = await pushNotification({
      req,
      eventKey: "WAREHOUSE_PUTAWAY_SAVED",
      title: `Warehouse slip ${slipCode} saved`,
      message: `${batch.batchCode} stored in ${store} (${stockCategory}, ${storedKg} kg)`,
      module: "Warehouse",
      zone: "Warehouse",
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batch.batchCode,
      severity: "success",
      meta: { slipCode, store, stockCategory, storedKg },
    });

    return res.json({ batch, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to save putaway slip", error: error.message });
  }
};

// PATCH /api/batches/:id/dispatch
const saveDispatchSlip = async (req, res) => {
  try {
    const { destination = "Export Gate" } = req.body;
    const batch = await Batch.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!batch) return res.status(404).json({ message: "Batch not found" });

    if (!batch.warehouse?.slipCode) {
      return res
        .status(400)
        .json({
          message: "Batch must be put away in Warehouse before dispatch",
        });
    }

    const slipCode =
      batch.dispatch?.slipCode ||
      (await makeNextDispatchCode(req.user.tenantId));
    const dispatchedKg = Number(batch.warehouse.storedKg || 0);

    batch.dispatch = {
      slipCode,
      dispatchedKg,
      destination: String(destination).trim(),
      dispatchedAt: new Date(),
    };
    batch.currentZone = "Dispatch";
    await batch.save();

    const notification = await pushNotification({
      req,
      eventKey: "WAREHOUSE_DISPATCH_SAVED",
      title: `Dispatch slip ${slipCode} saved`,
      message: `${batch.batchCode} dispatched (${dispatchedKg} kg) -> ${batch.dispatch.destination}`,
      module: "Warehouse",
      zone: "Dispatch",
      entityType: "Batch",
      entityId: batch._id,
      entityCode: batch.batchCode,
      severity: "info",
      meta: { slipCode, dispatchedKg, destination: batch.dispatch.destination },
    });

    return res.json({ batch, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to save dispatch slip", error: error.message });
  }
};

// GET /api/batches/cold-storage
const getColdStorageSummary = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const [chambers, batches] = await Promise.all([
      ColdChamber.find({ tenantId }).sort({ code: 1 }).lean(),
      Batch.find({ tenantId, currentZone: "Warehouse" }).lean(),
    ]);

    const stockByStoreKg = {};
    for (const b of batches) {
      const store = b.warehouse?.store || "Store 1";
      stockByStoreKg[store] =
        (stockByStoreKg[store] || 0) + Number(b.warehouse?.storedKg || 0);
    }

    const totalCapacityMt = chambers.reduce(
      (s, c) => s + Number(c.capacityMt || 0),
      0,
    );
    const enriched = chambers.map((c) => {
      const liveKg = stockByStoreKg[c.code] || 0;
      const stockMt = Number((liveKg / 1000).toFixed(2));
      const utilizationPct =
        c.capacityMt > 0
          ? Number(((stockMt / c.capacityMt) * 100).toFixed(1))
          : 0;
      const tempDeviation = c.currentTempC > c.targetTempC + 1;
      return { ...c, liveStockMt: stockMt, utilizationPct, tempDeviation };
    });

    const activeAlerts = enriched.flatMap((c) =>
      (c.alerts || [])
        .filter((a) => a.status === "Ongoing")
        .map((a) => ({ chamber: c.code, ...a })),
    );

    const now = Date.now();
    const expiringSoon = batches
      .filter((b) => {
        if (!b.packing?.bestBefore) return false;
        const daysLeft =
          (new Date(b.packing.bestBefore) - now) / (1000 * 60 * 60 * 24);
        return daysLeft <= 30;
      })
      .map((b) => ({
        batchCode: b.batchCode,
        product: b.packing?.productLabel || b.species,
        chamber: b.warehouse?.store || "Store 1",
        qtyMt: Number(((b.warehouse?.storedKg || 0) / 1000).toFixed(2)),
        bestBefore: b.packing.bestBefore,
      }));

    return res.json({
      summary: {
        totalCapacityMt,
        powerKwhToday: enriched.reduce(
          (s, c) => s + Number(c.powerKwhToday || 0),
          0,
        ),
        activeAlertsCount: activeAlerts.length,
        doorOpensToday: enriched.reduce(
          (s, c) => s + Number(c.doorOpensToday || 0),
          0,
        ),
        expiringSoonCount: expiringSoon.length,
      },
      chambers: enriched,
      activeAlerts,
      expiringSoon,
    });
  } catch (error) {
    return res
      .status(500)
      .json({
        message: "Failed to load cold storage summary",
        error: error.message,
      });
  }
};

// POST /api/batches/cold-storage/:code/telemetry
const logChamberTelemetry = async (req, res) => {
  try {
    const {
      currentTempC,
      powerKwhToday,
      doorOpenBy,
      doorPurpose,
      durationMin,
    } = req.body;
    const chamber = await ColdChamber.findOne({
      tenantId: req.user.tenantId,
      code: req.params.code.toUpperCase(),
    });
    if (!chamber) return res.status(404).json({ message: "Chamber not found" });

    if (currentTempC !== undefined && currentTempC !== null && currentTempC !== "") {
      const nextTemp = Number(currentTempC);
      if (Number.isNaN(nextTemp)) {
        return res.status(400).json({ message: "currentTempC must be a valid number" });
      }

      const prevTemp = chamber.currentTempC;
      chamber.currentTempC = nextTemp;

      let state = "Normal";
      if (nextTemp > chamber.targetTempC + 1) state = "Deviation";
      else if (prevTemp > chamber.targetTempC + 1) state = "Recovering";

      chamber.tempLogs.push({ tempC: nextTemp, state, recordedAt: new Date() });
      if (chamber.tempLogs.length > 96) {
        chamber.tempLogs = chamber.tempLogs.slice(-96);
      }
    }

    if (powerKwhToday !== undefined && powerKwhToday !== null && powerKwhToday !== "") {
      const nextPower = Number(powerKwhToday);
      if (Number.isNaN(nextPower) || nextPower < 0) {
        return res.status(400).json({ message: "powerKwhToday must be a non-negative number" });
      }
      chamber.powerKwhToday = nextPower;
    }

    let alertTriggered = false;
    if (chamber.currentTempC > chamber.targetTempC + 1) {
      chamber.alerts.push({
        triggerTempC: chamber.currentTempC,
        targetTempC: chamber.targetTempC,
        status: "Ongoing",
      });
      alertTriggered = true;
    }

    if (doorOpenBy) {
      chamber.doorOpensToday += 1;
      chamber.doorLogs.push({
        openedBy: String(doorOpenBy).trim(),
        purpose: doorPurpose ? String(doorPurpose).trim() : "Stock check",
        durationMin: Number(durationMin || 2),
      });
    }

    await chamber.save();

    const notification = await pushNotification({
      req,
      eventKey: alertTriggered
        ? "COLD_STORAGE_TEMP_ALERT"
        : "COLD_STORAGE_LOGGED",
      title: alertTriggered
        ? `${chamber.code} temp deviation (${chamber.currentTempC}°C)`
        : `${chamber.code} telemetry updated`,
      message: `${chamber.name}: ${chamber.currentTempC}°C (target ${chamber.targetTempC}°C)`,
      module: "ColdStorage",
      zone: "Warehouse",
      entityType: "ColdChamber",
      entityId: chamber._id,
      entityCode: chamber.code,
      severity: alertTriggered ? "alert" : "info",
    });

    return res.json({ chamber, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to log telemetry", error: error.message });
  }
};

// PATCH /api/batches/cold-storage/:code/alerts/:alertId/resolve
const resolveChamberAlert = async (req, res) => {
  const chamber = await ColdChamber.findOne({
    tenantId: req.user.tenantId,
    code: req.params.code.toUpperCase(),
  });
  if (!chamber) return res.status(404).json({ message: "Chamber not found" });

  const alert = chamber.alerts.id(req.params.alertId);
  if (!alert) return res.status(404).json({ message: "Alert not found" });

  alert.status = "Resolved";
  const mins = Math.max(1, Math.round((Date.now() - new Date(alert.loggedAt)) / 60000));
  alert.durationText = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;

  await chamber.save();
  return res.json({ chamber });
};

module.exports = {
  getWarehouseSummary,
  savePutawaySlip,
  saveDispatchSlip,
  getColdStorageSummary,
  logChamberTelemetry,
  resolveChamberAlert
};
