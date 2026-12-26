const Vendor = require("../models/Vendor");

// POST /api/vendors
const addVendor = async (req, res) => {
  try {
    const {
      name,
      centre,
      phone,
      paymentTermsDays,
    } = req.body;

    if (!name || !centre) {
      return res.status(400).json({ message: "name and centre are required" });
    }

    const vendor = await Vendor.create({
      tenantId: req.user.tenantId,
      facilityId: req.user.facilityId || "PLANT-01",
      name: String(name).trim(),
      centre: String(centre).trim(),
      phone: phone ? String(phone).trim() : "",
      paymentTermsDays: Number(paymentTermsDays) || 7,
    });

    return res.status(201).json({ vendor });
  } catch (error) {
    if (error.code === 11000) {
      return res
        .status(409)
        .json({ message: "Vendor with this name already exists" });
    }
    return res
      .status(500)
      .json({ message: "Failed to add vendor", error: error.message });
  }
};

// GET /api/vendors
const listVendors = async (req, res) => {
  try {
    const vendors = await Vendor.find({ tenantId: req.user.tenantId })
      .sort({ name: 1 })
      .lean();

    return res.json({ vendors });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load vendors", error: error.message });
  }
};

module.exports = { addVendor, listVendors };
