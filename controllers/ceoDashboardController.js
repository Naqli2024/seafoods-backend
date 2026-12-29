const PurchaseLot = require("../models/PurchaseLot");
const Batch = require("../models/Batch");
const ExportOrder = require("../models/ExportOrder");
const ColdChamber = require("../models/ColdChamber");
const Vendor = require("../models/Vendor");
const Notification = require("../models/Notification");

const toDateKey = (date) => new Date(date).toISOString().slice(0, 10);

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// GET /api/dashboard/ceo
const getCeoDashboard = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;

    const now = new Date();
    const todayKey = toDateKey(now);

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const yesterdayKey = toDateKey(yesterday);

    const weekAgo = new Date(now);
    weekAgo.setDate(now.getDate() - 6);
    weekAgo.setHours(0, 0, 0, 0);

    const [
      todayLots,
      yesterdayLots,
      weekLots,
      weekBatches,
      exportOrders,
      chambers,
      vendors,
      activityFeed,
    ] = await Promise.all([
      PurchaseLot.find({ tenantId, purchaseDate: todayKey }).lean(),
      PurchaseLot.find({ tenantId, purchaseDate: yesterdayKey }).lean(),
      PurchaseLot.find({
        tenantId,
        purchaseDate: { $gte: toDateKey(weekAgo), $lte: todayKey },
      }).lean(),
      Batch.find({ tenantId, createdAt: { $gte: weekAgo } }).lean(),
      ExportOrder.find({ tenantId }).sort({ createdAt: -1 }).lean(),
      ColdChamber.find({ tenantId }).sort({ chamberCode: 1 }).lean(),
      Vendor.find({ tenantId, isActive: true }).lean(),
      Notification.find({ tenantId }).sort({ createdAt: -1 }).limit(10).lean(),
    ]);

    // 1. Procurement Today
    const procurementTodayKg = todayLots.reduce(
      (sum, l) => sum + Number(l.quantityKg || 0),
      0,
    );
    const procurementYesterdayKg = yesterdayLots.reduce(
      (sum, l) => sum + Number(l.quantityKg || 0),
      0,
    );
    const procurementVsYesterdayPct =
      procurementYesterdayKg > 0
        ? Number(
            (
              ((procurementTodayKg - procurementYesterdayKg) /
                procurementYesterdayKg) *
              100
            ).toFixed(1),
          )
        : 0;

    // 2. Production Output (finished/frozen weight vs raw received)
    const todayBatches = weekBatches.filter(
      (b) => toDateKey(b.createdAt) === todayKey,
    );
    const productionTodayKg = todayBatches.reduce(
      (sum, b) =>
        sum +
        Number(
          b.freezing?.outputKg || b.packing?.packedKg || b.currentWeightKg || 0,
        ),
      0,
    );
    const receivedTodayKg = todayBatches.reduce(
      (sum, b) => sum + Number(b.receiving?.plantScaleKg || 0),
      0,
    );
    const yieldPct =
      receivedTodayKg > 0
        ? Number(((productionTodayKg / receivedTodayKg) * 100).toFixed(1))
        : 0;

    // 3. Export Orders Active
    const activeOrders = exportOrders.filter((o) => o.status !== "Shipped");
    const activeOrdersValueInr = activeOrders.reduce(
      (sum, o) => sum + Number(o.orderValueInr || 0),
      0,
    );
    const uniqueCountriesCount = new Set(
      activeOrders.map((o) => o.country).filter(Boolean),
    ).size;
    const shippedThisWeekCount = exportOrders.filter(
      (o) => o.status === "Shipped" && new Date(o.updatedAt) >= weekAgo,
    ).length;

    // 4. Cold Storage Stock
    const totalStockMt = chambers.reduce(
      (sum, c) => sum + Number(c.currentStockMt || c.stockMt || 0),
      0,
    );
    const totalCapacityMt = chambers.reduce(
      (sum, c) => sum + Number(c.capacityMt || 0),
      0,
    );
    const utilizationPct =
      totalCapacityMt > 0
        ? Number(((totalStockMt / totalCapacityMt) * 100).toFixed(1))
        : 0;

    // 5. Supplier Advances
    const supplierAdvancesInr = vendors.reduce(
      (sum, v) => sum + Number(v.advanceHeld || 0),
      0,
    );
    const suppliersWithAdvanceCount = vendors.filter(
      (v) => Number(v.advanceHeld || 0) > 0,
    ).length;

    // 6. Weekly Procurement vs Production (MT) - last 7 days
    const weeklyChart = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = toDateKey(d);

      const procKg = weekLots
        .filter((l) => l.purchaseDate === key)
        .reduce((sum, l) => sum + Number(l.quantityKg || 0), 0);

      const prodKg = weekBatches
        .filter((b) => toDateKey(b.createdAt) === key)
        .reduce(
          (sum, b) =>
            sum +
            Number(
              b.freezing?.outputKg ||
                b.packing?.packedKg ||
                b.currentWeightKg ||
                0,
            ),
          0,
        );

      weeklyChart.push({
        date: key,
        day: DAY_LABELS[d.getDay()],
        procurementMt: Number((procKg / 1000).toFixed(2)),
        productionMt: Number((prodKg / 1000).toFixed(2)),
      });
    }

    // 7. Alert Banner (ongoing temp deviations + warning notifications)
    const chamberAlerts = chambers
      .filter(
        (c) =>
          c.status === "Alert" ||
          c.hasActiveAlert ||
          Number(c.currentTempC) > -18.5,
      )
      .map(
        (c) =>
          `${c.name || c.chamberCode} temperature deviation: ${c.currentTempC}°C`,
      );

    const notifAlerts = activityFeed
      .filter((n) => n.severity === "warning" || n.severity === "error")
      .slice(0, 3)
      .map((n) => n.title);

    return res.json({
      alerts: [...chamberAlerts, ...notifAlerts],
      kpis: {
        procurementToday: {
          kg: Number(procurementTodayKg.toFixed(2)),
          lotsCount: todayLots.length,
          vsYesterdayPct: procurementVsYesterdayPct,
        },
        productionOutput: {
          kg: Number(productionTodayKg.toFixed(2)),
          yieldPct,
        },
        exportOrdersActive: {
          valueInr: activeOrdersValueInr,
          liveOrdersCount: activeOrders.length,
          countriesCount: uniqueCountriesCount,
          shippedThisWeekCount,
        },
        coldStorageStock: {
          stockMt: Number(totalStockMt.toFixed(2)),
          chambersCount: chambers.length,
          utilizationPct,
        },
        cashPosition: {
          availableInr: 0,
          receivedTodayInr: 0,
        },
        supplierAdvances: {
          outstandingInr: Number(supplierAdvancesInr.toFixed(2)),
          suppliersCount: suppliersWithAdvanceCount,
        },
      },
      weeklyChart,
      activeExportOrders: exportOrders.slice(0, 10),
      activityFeed: activityFeed.map((n) => ({
        _id: n._id,
        title: n.title,
        message: n.message,
        severity: n.severity,
        module: n.module,
        createdAt: n.createdAt,
      })),
      coldStorageStatus: chambers.map((c) => ({
        _id: c._id,
        chamberCode: c.chamberCode,
        name: c.name,
        currentTempC: c.currentTempC,
        targetTempC: c.targetTempC,
        status: Number(c.currentTempC) > -18.5 ? "Warning" : "OK",
      })),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to load CEO dashboard",
      error: error.message,
    });
  }
};

module.exports = { getCeoDashboard };
