const PurchaseLot = require("../models/PurchaseLot");
const Vendor = require("../models/Vendor");
const DailyRate = require("../models/DailyRate");

const getTodayKey = () => new Date().toISOString().slice(0, 10);

const makeNextLotCode = async (tenantId) => {
  const lots = await PurchaseLot.find({
    tenantId,
    lotCode: /^PL-\d+$/,
  })
    .select("lotCode")
    .lean();

  let maxNum = 0;
  for (const doc of lots) {
    const num = Number(doc.lotCode.slice(3));
    if (num > maxNum) maxNum = num;
  }

  return `PL-${String(maxNum + 1).padStart(4, "0")}`;
};

async function computeBenchmark(tenantId, purchaseDate, product, fallbackRate) {
  const docs = await DailyRate.find({ tenantId, rateDate: purchaseDate }).lean();
  let sum = 0;
  let count = 0;

  for (const doc of docs) {
    const quotes =
      doc.quotes instanceof Map ? Object.fromEntries(doc.quotes) : doc.quotes || {};
    const val = quotes[product];
    if (typeof val === "number" && !Number.isNaN(val)) {
      sum += val;
      count += 1;
    }
  }

  if (count > 0) return Number((sum / count).toFixed(2));
  return Number(fallbackRate);
}

// POST /api/purchase-lots
const createPurchaseLot = async (req, res) => {
  try {
    const {
      purchaseDate,
      vendorId,
      product,
      quantityKg,
      ratePerKg,
      benchmarkPerKg,
    } = req.body;

    if (!vendorId || !product || quantityKg === undefined || ratePerKg === undefined) {
      return res.status(400).json({
        message: "vendorId, product, quantityKg, and ratePerKg are required",
      });
    }

    const vendor = await Vendor.findOne({ _id: vendorId, tenantId: req.user.tenantId });
    if (!vendor) {
      return res.status(404).json({ message: "Vendor not found" });
    }

    const dateKey = purchaseDate || getTodayKey();
    const cleanProduct = String(product).trim();
    const kg = Number(quantityKg);
    const rate = Number(ratePerKg);

    const benchmark =
      benchmarkPerKg !== undefined && benchmarkPerKg !== null && benchmarkPerKg !== ""
        ? Number(benchmarkPerKg)
        : await computeBenchmark(req.user.tenantId, dateKey, cleanProduct, rate);

    const amount = Number((kg * rate).toFixed(2));
    const variancePct =
      benchmark > 0 ? Number((((rate - benchmark) / benchmark) * 100).toFixed(2)) : 0;
    const savingOrExcess = Number(((benchmark - rate) * kg).toFixed(2));

    const lotCode = await makeNextLotCode(req.user.tenantId);

    const lot = await PurchaseLot.create({
      tenantId: req.user.tenantId,
      facilityId: vendor.facilityId || req.user.facilityId || "PLANT-01",
      lotCode,
      purchaseDate: dateKey,
      vendorId: vendor._id,
      product: cleanProduct,
      quantityKg: kg,
      ratePerKg: rate,
      benchmarkPerKg: benchmark,
      variancePct,
      amount,
      savingOrExcess,
      createdBy: req.user.id,
    });

    return res.status(201).json({ lot });
  } catch (error) {
    const status = error.code === 11000 ? 409 : 400;
    return res
      .status(status)
      .json({ message: "Failed to log purchase lot", error: error.message });
  }
};

// GET /api/purchase-lots?date=YYYY-MM-DD
const listPurchaseLots = async (req, res) => {
  try {
    const purchaseDate = req.query.date || getTodayKey();

    const lots = await PurchaseLot.find({
      tenantId: req.user.tenantId,
      purchaseDate,
    })
      .populate("vendorId", "name centre")
      .sort({ createdAt: -1 })
      .lean();

    const summary = lots.reduce(
      (acc, lot) => {
        acc.totalKg += lot.quantityKg || 0;
        acc.totalAmount += lot.amount || 0;
        acc.netSaving += lot.savingOrExcess || 0;
        return acc;
      },
      { totalKg: 0, totalAmount: 0, netSaving: 0 }
    );

    summary.totalKg = Number(summary.totalKg.toFixed(2));
    summary.totalAmount = Number(summary.totalAmount.toFixed(2));
    summary.netSaving = Number(summary.netSaving.toFixed(2));

    return res.json({ purchaseDate, lots, summary });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load purchase lots", error: error.message });
  }
};

module.exports = { createPurchaseLot, listPurchaseLots };