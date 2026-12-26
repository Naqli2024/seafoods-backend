const DailyRate = require("../models/DailyRate");
const Vendor = require("../models/Vendor");

const getTodayKey = () => new Date().toISOString().slice(0, 10);

// GET /api/vendor-rates?date=YYYY-MM-DD
const getDailyRateBoard = async (req, res) => {
  try {
    const rateDate = req.query.date || getTodayKey();
    const tenantId = req.user.tenantId;

    const vendors = await Vendor.find({ tenantId, isActive: true })
      .select("name centre paymentTermsDays")
      .sort({ name: 1 })
      .lean();

    const rates = await DailyRate.find({ tenantId, rateDate }).lean();
    const rateByVendor = new Map(
      rates.map((r) => [String(r.vendorId), r.quotes || {}]),
    );

    const speciesTotals = {};
    const speciesCounts = {};

    const rows = vendors.map((v) => {
      const rawQuotes = rateByVendor.get(String(v._id)) || {};
      const quotes =
        rawQuotes instanceof Map ? Object.fromEntries(rawQuotes) : rawQuotes;

      for (const [species, price] of Object.entries(quotes)) {
        if (typeof price === "number" && !Number.isNaN(price)) {
          speciesTotals[species] = (speciesTotals[species] || 0) + price;
          speciesCounts[species] = (speciesCounts[species] || 0) + 1;
        }
      }

      return {
        vendorId: v._id,
        name: v.name,
        centre: v.centre,
        paymentTermsDays: v.paymentTermsDays,
        quotes,
      };
    });

    const benchmarks = {};
    for (const species of Object.keys(speciesTotals)) {
      benchmarks[species] = Number(
        (speciesTotals[species] / speciesCounts[species]).toFixed(2),
      );
    }

    return res.json({ rateDate, rows, benchmarks });
  } catch (error) {
    return res
      .status(500)
      .json({
        message: "Failed to load daily rate board",
        error: error.message,
      });
  }
};

// PUT /api/vendor-rates/:vendorId
const upsertVendorDailyRate = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const rateDate = req.body.rateDate || getTodayKey();
    const quotes = req.body.quotes || {};

    const vendor = await Vendor.findOne({
      _id: vendorId,
      tenantId: req.user.tenantId,
    });
    if (!vendor) {
      return res.status(404).json({ message: "Vendor not found" });
    }

    // Build $set paths so editing one species cell doesn't wipe the other species
    const setOps = { updatedBy: req.user.id };
    for (const [species, price] of Object.entries(quotes)) {
      if (price === null || price === "") {
        continue;
      }
      const num = Number(price);
      if (Number.isNaN(num) || num < 0) {
        return res
          .status(400)
          .json({ message: `Invalid quote for ${species}` });
      }
      setOps[`quotes.${species.trim()}`] = num;
    }

    const doc = await DailyRate.findOneAndUpdate(
      { tenantId: req.user.tenantId, vendorId: vendor._id, rateDate },
      {
        $set: setOps,
        $setOnInsert: {
          tenantId: req.user.tenantId,
          facilityId: vendor.facilityId || req.user.facilityId || "PLANT-01",
          vendorId: vendor._id,
          rateDate,
        },
      },
      { new: true, upsert: true },
    );

    return res.json({ rate: doc });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to update daily rate", error: error.message });
  }
};

module.exports = { getDailyRateBoard, upsertVendorDailyRate };
