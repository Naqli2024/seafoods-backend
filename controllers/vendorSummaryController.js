const Vendor = require("../models/Vendor");
const PurchaseLot = require("../models/PurchaseLot");
const VendorPayout = require("../models/VendorPayout");

const getTodayKey = () => new Date().toISOString().slice(0, 10);

const toGrade = (score) => {
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  return "D";
};

// GET /api/vendor-summary?date=YYYY-MM-DD
const getVendorSummary = async (req, res) => {
  try {
    const dateKey = req.query.date || getTodayKey();
    const tenantId = req.user.tenantId;

    const [vendors, lots, payouts] = await Promise.all([
      Vendor.find({ tenantId, isActive: true }).lean(),
      PurchaseLot.find({ tenantId, purchaseDate: dateKey }).lean(),
      VendorPayout.find({ tenantId, payoutDate: dateKey }).lean(),
    ]);

    const centres = new Set(vendors.map((v) => v.centre).filter(Boolean));

    let totalKg = 0;
    let totalPurchaseCost = 0;
    let vsBenchmarkSaving = 0;
    const purchaseByVendor = new Map();

    for (const lot of lots) {
      const kg = lot.quantityKg || 0;
      const amt = lot.amount || 0;
      totalKg += kg;
      totalPurchaseCost += amt;
      vsBenchmarkSaving += lot.savingOrExcess || 0;

      const key = String(lot.vendorId);
      purchaseByVendor.set(key, (purchaseByVendor.get(key) || 0) + amt);
    }

    let paidToday = 0;
    const paidByVendor = new Map();
    for (const p of payouts) {
      const amt = p.amount || 0;
      paidToday += amt;
      const key = String(p.vendorId);
      paidByVendor.set(key, (paidByVendor.get(key) || 0) + amt);
    }

    let payableOutstanding = 0;
    for (const v of vendors) {
      const key = String(v._id);
      const opening = v.openingBalance || 0;
      const advance = v.advanceHeld || 0;
      const bought = purchaseByVendor.get(key) || 0;
      const paid = paidByVendor.get(key) || 0;
      payableOutstanding += opening + bought - paid - advance;
    }

    const avgRatePerKg =
      totalKg > 0 ? Number((totalPurchaseCost / totalKg).toFixed(2)) : 0;

    return res.json({
      date: dateKey,
      activeVendors: vendors.length,
      landingCentresCount: centres.size,
      todayPurchaseCost: Number(totalPurchaseCost.toFixed(2)),
      totalKg: Number(totalKg.toFixed(2)),
      avgRatePerKg,
      vsBenchmarkSaving: Number(vsBenchmarkSaving.toFixed(2)),
      payableOutstanding: Number(payableOutstanding.toFixed(2)),
      paidToday: Number(paidToday.toFixed(2)),
      payoutCount: payouts.length,
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load vendor summary", error: error.message });
  }
};

// GET /api/vendor-rankings?date=YYYY-MM-DD
const getVendorRankings = async (req, res) => {
  try {
    const dateKey = req.query.date || getTodayKey();
    const tenantId = req.user.tenantId;

    const [vendors, lots] = await Promise.all([
      Vendor.find({ tenantId, isActive: true }).lean(),
      PurchaseLot.find({ tenantId, purchaseDate: dateKey }).lean(),
    ]);

    const lotsByVendor = new Map();
    for (const lot of lots) {
      const key = String(lot.vendorId);
      if (!lotsByVendor.has(key)) lotsByVendor.set(key, []);
      lotsByVendor.get(key).push(lot);
    }

    // Simple Phase 1 formula matching your screen weights (Price 40, Quality 30, Delivery 20, Volume 10)
    const maxKg = Math.max(
      1,
      ...vendors.map((v) =>
        (lotsByVendor.get(String(v._id)) || []).reduce(
          (s, l) => s + (l.quantityKg || 0),
          0,
        ),
      ),
    );

    const rankings = vendors
      .map((v) => {
        const vLots = lotsByVendor.get(String(v._id)) || [];
        const volumeKg = vLots.reduce((s, l) => s + (l.quantityKg || 0), 0);

        const avgVarPct =
          vLots.length > 0
            ? vLots.reduce((s, l) => s + (l.variancePct || 0), 0) / vLots.length
            : 0;

        // Lower rate vs benchmark gives higher price score (clamped 0..100)
        const priceScore = Math.max(0, Math.min(100, 85 - avgVarPct * 5));
        const qcPassRate = vLots.length > 0 ? 96 : 90; // placeholder until linked to Batch landing QC
        const onTimeRate = vLots.length > 0 ? 95 : 90; // placeholder until linked to GatePass/PO ETA
        const volumeScore = (volumeKg / maxKg) * 100;

        const score = Number(
          (
            priceScore * 0.4 +
            qcPassRate * 0.3 +
            onTimeRate * 0.2 +
            volumeScore * 0.1
          ).toFixed(1),
        );

        return {
          vendorId: v._id,
          name: v.name,
          centre: v.centre,
          priceVsBenchmarkPct: Number(avgVarPct.toFixed(1)),
          qcPassRate,
          onTimeRate,
          volumeKg: Number(volumeKg.toFixed(2)),
          score,
          grade: toGrade(score),
        };
      })
      .sort((a, b) => b.score - a.score)
      .map((row, idx) => ({ rank: idx + 1, ...row }));

    const topVendor = rankings[0] || null;

    return res.json({ date: dateKey, topVendor, rankings });
  } catch (error) {
    return res
      .status(500)
      .json({
        message: "Failed to load vendor rankings",
        error: error.message,
      });
  }
};

module.exports = { getVendorSummary, getVendorRankings };
