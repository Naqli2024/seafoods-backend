const ZoneConfig = require("../models/ZoneConfig");
const TransferSlip = require("../models/TransferSlip");
const PurchaseLot = require("../models/PurchaseLot");
const Batch = require("../models/Batch");

const DEFAULT_ZONES = [
  {
    key: "Purchase",
    order: 1,
    label: "Purchase",
    shortLabel: "PURCHASE",
    premises: "Head office (Accounts)",
    slips: "Purchase order slip",
    handOff: "Inter-premises transfer",
    routePath: "/purchase",
  },
  {
    key: "Receiving",
    order: 2,
    label: "Receiving Area",
    shortLabel: "RECEIVING",
    premises: "Premises 1 — Main plant",
    slips: "Weighing & receiving slip · Landing QC slip",
    handOff: "Same premises",
    routePath: "/receiving",
  },
  {
    key: "Peeling",
    order: 3,
    label: "Peeling / Cleaning Area",
    shortLabel: "PEELING / CLEANING",
    premises: "Premises 1 — Main plant",
    slips: "Peeling / cleaning slip",
    handOff: "Same premises",
    routePath: "/peeling",
  },
  {
    key: "Pre-processing",
    order: 4,
    label: "Pre-processing Area",
    shortLabel: "PRE-PROCESSING",
    premises: "Premises 1 — Main plant",
    slips: "Pre-processing slip",
    handOff: "Same premises",
    routePath: "/pre-processing",
  },
  {
    key: "Grading",
    order: 5,
    label: "Processing Area — Grading",
    shortLabel: "PROCESSING",
    premises: "Premises 1 — Main plant",
    slips: "Grading slip",
    handOff: "Same premises",
    routePath: "/grading",
  },
  {
    key: "Freezing",
    order: 6,
    label: "Freezing Area",
    shortLabel: "FREEZING",
    premises: "Premises 1 — Main plant",
    slips: "Freezing slip",
    handOff: "Same premises",
    routePath: "/freezing",
  },
  {
    key: "Packing",
    order: 7,
    label: "Packing Area",
    shortLabel: "PACKING",
    premises: "Premises 1 — Main plant",
    slips: "Packing slip",
    handOff: "Inter-premises transfer",
    routePath: "/packing",
  },
  {
    key: "Warehouse",
    order: 8,
    label: "Warehouse",
    shortLabel: "WAREHOUSE",
    premises: "Premises 2 — Cold store",
    slips: "Warehouse putaway slip · Dispatch slip",
    handOff: "Dispatch",
    routePath: "/warehouse",
  },
];

const getOrCreateConfig = async (tenantId, facilityId = "PLANT-01") => {
  let config = await ZoneConfig.findOne({ tenantId });
  if (!config) {
    config = await ZoneConfig.create({
      tenantId,
      facilityId,
      zones: DEFAULT_ZONES,
    });
  }
  return config;
};

const makeNextTransferCode = async (tenantId) => {
  const docs = await TransferSlip.find({ tenantId, slipCode: /^IPT-\d+$/ })
    .select("slipCode")
    .lean();
  let maxNum = 0;
  for (const d of docs) {
    const n = Number(d.slipCode.slice(4));
    if (n > maxNum) maxNum = n;
  }
  return `IPT-${String(maxNum + 1).padStart(4, "0")}`;
};

// GET /api/zone-map
const getZoneMap = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const config = await getOrCreateConfig(tenantId, req.user.facilityId);

    const [openLots, batches, transferSlips] = await Promise.all([
      PurchaseLot.find({ tenantId, status: "Open" }).lean(),
      Batch.find({ tenantId, status: { $ne: "Completed" } }).lean(),
      TransferSlip.find({ tenantId }).sort({ createdAt: -1 }).limit(30).lean(),
    ]);

    const zoneMapByKey = new Map(config.zones.map((z) => [z.key, z]));

    const rows = config.zones
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((z) => {
        let count = 0;
        let kg = 0;

        if (z.key === "Purchase") {
          count = openLots.length;
          kg = openLots.reduce((sum, l) => sum + Number(l.quantityKg || 0), 0);
        } else {
          const matching = batches.filter(
            (b) =>
              String(b.currentZone || "").toLowerCase() === z.key.toLowerCase(),
          );
          count = matching.length;
          kg = matching.reduce(
            (sum, b) =>
              sum + Number(b.currentWeightKg || b.receiving?.plantScaleKg || 0),
            0,
          );
        }

        const nextZone = config.zones.find((nz) => nz.order === z.order + 1);
        const handOff =
          z.order === config.zones.length
            ? "Dispatch"
            : nextZone && nextZone.premises !== z.premises
              ? "Inter-premises transfer"
              : "Same premises";

        return {
          order: z.order,
          key: z.key,
          label: z.label,
          shortLabel: z.shortLabel,
          premises: z.premises,
          pendingCount: count,
          pendingKg: Number(kg.toFixed(2)),
          slips: z.slips,
          handOff,
          routePath: z.routePath,
        };
      });

    // Keep stored handOff aligned if premises changed
    for (const row of rows) {
      const target = zoneMapByKey.get(row.key);
      if (target) target.handOff = row.handOff;
    }

    return res.json({
      premisesOptions: config.premisesOptions,
      hierarchy: rows.map((r) => ({
        key: r.key,
        shortLabel: r.shortLabel,
        premises: r.premises,
        count: r.pendingCount,
        routePath: r.routePath,
      })),
      zones: rows,
      transferSlips,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to load plant zone map",
      error: error.message,
    });
  }
};

// PATCH /api/zone-map/premises
const updateZonePremises = async (req, res) => {
  try {
    const { zoneKey, premises } = req.body;
    if (!zoneKey || !premises) {
      return res
        .status(400)
        .json({ message: "zoneKey and premises are required" });
    }

    const config = await getOrCreateConfig(
      req.user.tenantId,
      req.user.facilityId,
    );
    const zone = config.zones.find((z) => z.key === zoneKey);
    if (!zone) return res.status(404).json({ message: "Zone not found" });

    zone.premises = String(premises).trim();

    // Recompute handOff badges across zones
    const sorted = config.zones.slice().sort((a, b) => a.order - b.order);
    for (let i = 0; i < sorted.length; i += 1) {
      if (i === sorted.length - 1) {
        sorted[i].handOff = "Dispatch";
      } else {
        sorted[i].handOff =
          sorted[i + 1].premises !== sorted[i].premises
            ? "Inter-premises transfer"
            : "Same premises";
      }
    }

    await config.save();
    return res.json({ zone, zones: sorted });
  } catch (error) {
    return res.status(400).json({
      message: "Failed to update zone premises",
      error: error.message,
    });
  }
};

// POST /api/zone-map/transfer-slips (manual or called when a batch crosses premises)
const createTransferSlip = async (req, res) => {
  try {
    const {
      lotCode,
      batchId,
      fromZone,
      toZone,
      fromPremises,
      toPremises,
      kg = 0,
    } = req.body;
    if (!fromZone || !toZone || !fromPremises || !toPremises) {
      return res.status(400).json({
        message: "fromZone, toZone, fromPremises, and toPremises are required",
      });
    }

    const slipCode = await makeNextTransferCode(req.user.tenantId);
    const slip = await TransferSlip.create({
      tenantId: req.user.tenantId,
      facilityId: req.user.facilityId || "PLANT-01",
      slipCode,
      lotCode: String(lotCode || "").trim(),
      batchId: batchId || undefined,
      fromZone: String(fromZone).trim(),
      toZone: String(toZone).trim(),
      fromPremises: String(fromPremises).trim(),
      toPremises: String(toPremises).trim(),
      kg: Number(kg || 0),
      status: "Raised",
      createdBy: req.user.id || req.user._id,
    });

    return res.status(201).json({ transferSlip: slip });
  } catch (error) {
    return res.status(400).json({
      message: "Failed to create transfer slip",
      error: error.message,
    });
  }
};

module.exports = { getZoneMap, updateZonePremises, createTransferSlip };
