const MonthlyRate = require("../models/MonthlyRate");

const getCurrentMonthKey = () => new Date().toISOString().slice(0, 7);

// GET /api/monthly-rates?month=YYYY-MM
const getMonthlyRates = async (req, res) => {
  try {
    const month = req.query.month || getCurrentMonthKey();
    const rates = await MonthlyRate.find({
      tenantId: req.user.tenantId,
      month,
    })
      .sort({ product: 1 })
      .lean();

    return res.json({ month, rates });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load monthly rates", error: error.message });
  }
};

// PUT /api/monthly-rates
const upsertMonthlyRate = async (req, res) => {
  try {
    const { month, product, rateType, standardRatePerKg } = req.body;

    if (!product || standardRatePerKg === undefined) {
      return res.status(400).json({
        message: "product and standardRatePerKg are required",
      });
    }

    const targetMonth = month || getCurrentMonthKey();
    const normalizedProduct = String(product).trim();

    const rate = await MonthlyRate.findOneAndUpdate(
      {
        tenantId: req.user.tenantId,
        month: targetMonth,
        product: normalizedProduct,
      },
      {
        $set: {
          rateType: rateType || "Market",
          standardRatePerKg: Number(standardRatePerKg),
          updatedBy: req.user.id,
        },
        $setOnInsert: {
          tenantId: req.user.tenantId,
          facilityId: req.user.facilityId || "PLANT-01",
          month: targetMonth,
          product: normalizedProduct,
        },
      },
      { new: true, upsert: true, runValidators: true }
    );

    return res.json({ rate });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to save monthly rate", error: error.message });
  }
};

module.exports = { getMonthlyRates, upsertMonthlyRate };