const VendorPayout = require("../models/VendorPayout");
const Vendor = require("../models/Vendor");
const PurchaseLot = require("../models/PurchaseLot");

const getTodayKey = () => new Date().toISOString().slice(0, 10);

const makeNextVoucherCode = async (tenantId) => {
  const docs = await VendorPayout.find({
    tenantId,
    voucherCode: /^PV-\d+$/,
  })
    .select("voucherCode")
    .lean();

  let maxNum = 0;
  for (const doc of docs) {
    const num = Number(doc.voucherCode.slice(3));
    if (num > maxNum) maxNum = num;
  }

  return `PV-${String(maxNum + 1).padStart(4, "0")}`;
};

// POST /api/vendor-payouts
const createVendorPayout = async (req, res) => {
  try {
    const { vendorId, mode, amount, payoutDate, notes } = req.body;

    if (!vendorId || amount === undefined || Number(amount) <= 0) {
      return res.status(400).json({
        message: "vendorId and positive amount are required",
      });
    }

    const vendor = await Vendor.findOne({
      _id: vendorId,
      tenantId: req.user.tenantId,
    });
    if (!vendor) {
      return res.status(404).json({ message: "Vendor not found" });
    }

    const voucherCode = await makeNextVoucherCode(req.user.tenantId);
    const dateKey = payoutDate || getTodayKey();

    const payout = await VendorPayout.create({
      tenantId: req.user.tenantId,
      facilityId: vendor.facilityId || req.user.facilityId || "PLANT-01",
      voucherCode,
      payoutDate: dateKey,
      vendorId: vendor._id,
      mode: mode || "UPI",
      amount: Number(amount),
      notes: notes ? String(notes).trim() : "",
      createdBy: req.user.id,
    });

    return res.status(201).json({ payout });
  } catch (error) {
    const status = error.code === 11000 ? 409 : 400;
    return res
      .status(status)
      .json({ message: "Failed to record payout", error: error.message });
  }
};

// GET /api/vendor-payouts?date=YYYY-MM-DD
const getPayoutsAndPayables = async (req, res) => {
  try {
    const dateKey = req.query.date || getTodayKey();
    const tenantId = req.user.tenantId;

    const [vendors, lots, payouts] = await Promise.all([
      Vendor.find({ tenantId, isActive: true }).sort({ name: 1 }).lean(),
      PurchaseLot.find({ tenantId, purchaseDate: dateKey }).lean(),
      VendorPayout.find({ tenantId, payoutDate: dateKey })
        .populate("vendorId", "name")
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const purchaseByVendor = new Map();
    for (const lot of lots) {
      const key = String(lot.vendorId);
      purchaseByVendor.set(
        key,
        (purchaseByVendor.get(key) || 0) + (lot.amount || 0),
      );
    }

    const paidByVendor = new Map();
    for (const p of payouts) {
      const key = String(p.vendorId?._id || p.vendorId);
      paidByVendor.set(key, (paidByVendor.get(key) || 0) + (p.amount || 0));
    }

    const payables = vendors.map((v) => {
      const key = String(v._id);
      const openingBalance = v.openingBalance || 0;
      const advanceHeld = v.advanceHeld || 0;
      const todayPurchase = purchaseByVendor.get(key) || 0;
      const paidToday = paidByVendor.get(key) || 0;
      const netPayable =
        openingBalance + todayPurchase - paidToday - advanceHeld;

      return {
        vendorId: v._id,
        name: v.name,
        paymentTermsDays: v.paymentTermsDays,
        openingBalance,
        todayPurchase,
        paidToday,
        advanceHeld,
        netPayable,
      };
    });

    return res.json({
      payoutDate: dateKey,
      payables,
      register: payouts,
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load payouts", error: error.message });
  }
};

module.exports = { createVendorPayout, getPayoutsAndPayables };
