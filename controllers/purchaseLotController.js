const PurchaseLot = require("../models/PurchaseLot");
const Vendor = require("../models/Vendor");
const VendorSlip = require("../models/VendorSlip");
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

const makeNextSlipCode = async (tenantId) => {
  const slips = await VendorSlip.find({
    tenantId,
    slipCode: /^VS-\d+$/,
  })
    .select("slipCode")
    .lean();

  let maxNum = 0;
  for (const doc of slips) {
    const num = Number(doc.slipCode.slice(3));
    if (num > maxNum) maxNum = num;
  }

  return `VS-${String(maxNum + 1).padStart(4, "0")}`;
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

function calcLotTotals(kg, rate, benchmark) {
  const amount = Number((kg * rate).toFixed(2));
  const variancePct =
    benchmark > 0 ? Number((((rate - benchmark) / benchmark) * 100).toFixed(2)) : 0;
  const savingOrExcess = Number(((benchmark - rate) * kg).toFixed(2));
  return { amount, variancePct, savingOrExcess };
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
      arrival = "Today",
      status = "Open",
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

    const { amount, variancePct, savingOrExcess } = calcLotTotals(kg, rate, benchmark);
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
      arrival: String(arrival || "Today").trim(),
      status: ["Open", "Received"].includes(status) ? status : "Open",
      variancePct,
      amount,
      savingOrExcess,
      createdBy: req.user.id || req.user._id,
    });

    // Auto-create linked VendorSlip (batchCode stays empty until saveReceivingSlip())
    const slipCode = await makeNextSlipCode(req.user.tenantId);
    const vendorSlip = await VendorSlip.create({
      tenantId: req.user.tenantId,
      facilityId: lot.facilityId,
      slipCode,
      batchCode: "",
      vendorId: vendor._id,
      purchaseLotId: lot._id,
      kg: lot.quantityKg,
      ratePerKg: null,
      status: "Pending Accounts",
      createdBy: req.user.id || req.user._id,
    });

    const notification = await pushNotification({
      req,
      eventKey: "PURCHASE_LOT_CREATED",
      title: `Purchase lot ${lot.lotCode} created`,
      message: `${vendor.name} · ${kg} kg ${cleanProduct} @ ₹${rate} (slip ${vendorSlip.slipCode})`,
      module: "Purchase",
      zone: "Purchase",
      entityType: "PurchaseLot",
      entityId: lot._id,
      entityCode: lot.lotCode,
      severity: "info",
      meta: { vendorSlipCode: vendorSlip.slipCode, amount, variancePct },
    });

    return res.status(201).json({ lot, vendorSlip, notification });
  } catch (error) {
    const statusCode = error.code === 11000 ? 409 : 400;
    return res
      .status(statusCode)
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

// GET /api/purchase-lots/all (for Purchase orders table)
const getAllPurchaseLots = async (req, res) => {
  try {
    const filter = { tenantId: req.user.tenantId };
    if (req.query.status) filter.status = req.query.status;

    const lots = await PurchaseLot.find(filter)
      .populate("vendorId", "name centre")
      .sort({ createdAt: -1 })
      .lean();

    const openPosCount = lots.filter((l) => l.status === "Open").length;
    return res.json({ openPosCount, lots });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load all purchase lots", error: error.message });
  }
};

// GET /api/purchase-lots/vendor-slips (Vendor slips + Recent slips - Purchase)
const getVendorSlips = async (req, res) => {
  try {
    const slips = await VendorSlip.find({ tenantId: req.user.tenantId })
      .populate("vendorId", "name centre")
      .populate("purchaseLotId", "lotCode ratePerKg status")
      .sort({ createdAt: -1 })
      .lean();

    const pendingAccountsCount = slips.filter(
      (s) => s.status === "Pending Accounts"
    ).length;

    return res.json({ pendingAccountsCount, slips });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load vendor slips", error: error.message });
  }
};

// POST /api/purchase-lots/vendor-slips
const createVendorSlip = async (req, res) => {
  try {
    const {
      vendorId,
      purchaseLotId,
      batchCode = "",
      kg,
      ratePerKg = null,
      status = "Pending Accounts",
    } = req.body;

    if (!vendorId || kg === undefined) {
      return res.status(400).json({ message: "vendorId and kg are required" });
    }

    const vendor = await Vendor.findOne({ _id: vendorId, tenantId: req.user.tenantId });
    if (!vendor) return res.status(404).json({ message: "Vendor not found" });

    const slipCode = await makeNextSlipCode(req.user.tenantId);
    const parsedRate =
      ratePerKg === null || ratePerKg === undefined || ratePerKg === ""
        ? null
        : Number(ratePerKg);

    const slip = await VendorSlip.create({
      tenantId: req.user.tenantId,
      facilityId: vendor.facilityId || req.user.facilityId || "PLANT-01",
      slipCode,
      batchCode: String(batchCode).trim(),
      vendorId: vendor._id,
      purchaseLotId: purchaseLotId || undefined,
      kg: Number(kg),
      ratePerKg: parsedRate,
      status,
      postedAt: status === "Posted" ? new Date() : undefined,
      createdBy: req.user.id || req.user._id,
    });

    const notification = await pushNotification({
      req,
      eventKey: "VENDOR_SLIP_CREATED",
      title: `Vendor slip ${slip.slipCode} logged`,
      message: `${vendor.name} · ${slip.kg} kg (${slip.status})`,
      module: "Purchase",
      zone: "Purchase",
      entityType: "VendorSlip",
      entityId: slip._id,
      entityCode: slip.slipCode,
      severity: "info",
    });

    return res.status(201).json({ slip, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to create vendor slip", error: error.message });
  }
};

// PATCH /api/purchase-lots/vendor-slips/:id/rate-post
const rateAndPostVendorSlip = async (req, res) => {
  try {
    const { ratePerKg, purchaseLotId } = req.body;
    const rate = Number(ratePerKg);
    if (!rate || Number.isNaN(rate) || rate <= 0) {
      return res.status(400).json({ message: "Valid ratePerKg is required" });
    }

    const slip = await VendorSlip.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!slip) return res.status(404).json({ message: "Vendor slip not found" });

    const targetLotId = purchaseLotId || slip.purchaseLotId;
    let updatedLot = null;

    if (targetLotId) {
      const lot = await PurchaseLot.findOne({
        _id: targetLotId,
        tenantId: req.user.tenantId,
      });
      if (!lot) return res.status(404).json({ message: "Linked purchase lot not found" });

      const totals = calcLotTotals(lot.quantityKg, rate, lot.benchmarkPerKg || rate);
      lot.ratePerKg = rate;
      lot.amount = totals.amount;
      lot.variancePct = totals.variancePct;
      lot.savingOrExcess = totals.savingOrExcess;
      await lot.save();

      slip.purchaseLotId = lot._id;
      updatedLot = lot;
    }

    slip.ratePerKg = rate;
    slip.status = "Posted";
    slip.postedAt = new Date();
    await slip.save();

    const notification = await pushNotification({
      req,
      eventKey: "VENDOR_SLIP_POSTED",
      title: `Slip ${slip.slipCode} rated & posted`,
      message: `${slip.slipCode} @ ₹${rate}/kg${updatedLot ? ` → ${updatedLot.lotCode}` : ""}`,
      module: "Purchase",
      zone: "Purchase",
      entityType: "VendorSlip",
      entityId: slip._id,
      entityCode: slip.slipCode,
      severity: "success",
      meta: {
        ratePerKg: rate,
        purchaseLotId: updatedLot?._id || null,
        lotCode: updatedLot?.lotCode || null,
      },
    });

    return res.json({ slip, purchaseLot: updatedLot, notification });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to rate and post vendor slip", error: error.message });
  }
};

module.exports = {
  createPurchaseLot,
  listPurchaseLots,
  getAllPurchaseLots,
  getVendorSlips,
  createVendorSlip,
  rateAndPostVendorSlip,
};