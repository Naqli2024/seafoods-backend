const mongoose = require("mongoose");
const ExportOrder = require("../models/ExportOrder");
const { pushNotification } = require("./notificationController");
const OrderSlip = require("../models/OrderSlip");

const parseMarginPct = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isNaN(num) ? NaN : num;
};

// GET /api/export-orders
const getExportOrders = async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const filter = { tenantId };
    if (req.query.status) filter.status = req.query.status;

    const orders = await ExportOrder.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const totalOrderValueInr = orders.reduce(
      (sum, o) => sum + Number(o.orderValueInr || 0),
      0,
    );

    const shippedOrders = orders.filter((o) => o.status === "Shipped");
    const shippedThisMonthOrders = shippedOrders.filter(
      (o) => new Date(o.updatedAt) >= monthStart,
    );
    const shippedThisMonthInr = shippedThisMonthOrders.reduce(
      (sum, o) => sum + Number(o.orderValueInr || 0),
      0,
    );

    const pendingOrders = orders.filter((o) => o.status !== "Shipped");
    const pendingDispatchInr = pendingOrders.reduce(
      (sum, o) => sum + Number(o.orderValueInr || 0),
      0,
    );

    const marginRows = orders.filter(
      (o) => typeof o.marginPct === "number" && !Number.isNaN(o.marginPct),
    );
    const avgMarginPct =
      marginRows.length > 0
        ? Number(
            (
              marginRows.reduce((sum, o) => sum + o.marginPct, 0) /
              marginRows.length
            ).toFixed(1),
          )
        : 0;

    return res.json({
      summary: {
        totalOrderValueInr,
        shippedThisMonthInr,
        shippedContainersCount: shippedThisMonthOrders.length,
        pendingDispatchInr,
        pendingOrdersCount: pendingOrders.length,
        avgMarginPct,
      },
      orders,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to load export orders",
      error: error.message,
    });
  }
};

// POST /api/export-orders
const createExportOrder = async (req, res) => {
  try {
    const {
      orderCode,
      orderRef,
      orderSlipId,
      orderSlipCode,
      customerName,
      country,
      product,
      qtyMt,
      ratePerKgUsd,
      usdToInrRate = 84,
      linkedLc = "",
      linkedLot = "",
      status = "Awaiting LC",
      marginPct = null,
    } = req.body;

    const code = String(orderCode || orderRef || "").trim().toUpperCase();
    if (!code) {
      return res.status(400).json({ message: "orderCode (orderRef) is required" });
    }

    const parsedMargin = parseMarginPct(marginPct);
    if (Number.isNaN(parsedMargin)) {
      return res.status(400).json({ message: "marginPct must be a valid number" });
    }

    const validSlipId =
      orderSlipId && mongoose.isValidObjectId(orderSlipId) ? orderSlipId : null;

    const linkedSlip = validSlipId
      ? await OrderSlip.findOne({ _id: validSlipId, tenantId: req.user.tenantId }).lean()
      : orderSlipCode
        ? await OrderSlip.findOne({
            tenantId: req.user.tenantId,
            slipCode: String(orderSlipCode).trim().toUpperCase(),
          }).lean()
        : null;

    const resolvedCustomer = String(customerName || linkedSlip?.customerName || "").trim();
    const resolvedProduct = String(
      product ||
        (linkedSlip
          ? `${linkedSlip.species} ${linkedSlip.grade} ${linkedSlip.frozenForm}`.trim()
          : "")
    ).trim();
    const resolvedQtyMt =
      qtyMt !== undefined && qtyMt !== null && qtyMt !== ""
        ? Number(qtyMt)
        : linkedSlip?.requiredKg
          ? Number((linkedSlip.requiredKg / 1000).toFixed(2))
          : 0;

    const rateUsd = Number(ratePerKgUsd);
    const fx = Number(usdToInrRate) || 84;

    if (!resolvedCustomer || !country || !resolvedProduct || !resolvedQtyMt || !rateUsd) {
      return res.status(400).json({
        message: "orderCode, customerName, country, product, qtyMt, and ratePerKgUsd are required",
      });
    }

    const orderValueInr = Math.round(resolvedQtyMt * 1000 * rateUsd * fx);

    const order = await ExportOrder.create({
      tenantId: req.user.tenantId,
      facilityId: req.user.facilityId || "PLANT-01",
      orderCode: code,
      orderSlipId: linkedSlip?._id || undefined,
      orderSlipCode: linkedSlip?.slipCode || (orderSlipCode ? String(orderSlipCode).trim().toUpperCase() : ""),
      customerName: resolvedCustomer,
      country: String(country).trim().toUpperCase(),
      product: resolvedProduct,
      qtyMt: resolvedQtyMt,
      ratePerKgUsd: rateUsd,
      usdToInrRate: fx,
      orderValueInr,
      linkedLc: String(linkedLc || "").trim(),
      linkedLot: String(linkedLot || linkedSlip?.lotCode || "PL-0001").trim(),
      status,
      marginPct: parsedMargin,
      createdBy: req.user._id,
    });

    const notification = await pushNotification({
      req,
      eventKey: "EXPORT_ORDER_CREATED",
      title: `Export order ${order.orderCode} linked`,
      message: `${order.customerName} (${order.country}) · ${order.qtyMt} MT ${order.product}`,
      module: "Trade",
      zone: "Dispatch",
      entityType: "ExportOrder",
      entityId: order._id,
      entityCode: order.orderCode,
      severity: "info",
    });

    return res.status(201).json({ order, notification });
  } catch (error) {
    return res.status(400).json({
      message: "Failed to create export order",
      error: error.message,
    });
  }
};

// PATCH /api/export-orders/:id/status
const updateExportOrderStatus = async (req, res) => {
  try {
    const { status, linkedLc, linkedLot, marginPct } = req.body;
    const order = await ExportOrder.findOne({
      _id: req.params.id,
      tenantId: req.user.tenantId,
    });
    if (!order) {
      return res.status(404).json({ message: "Export order not found" });
    }

    if (status) order.status = status;
    if (linkedLc !== undefined) order.linkedLc = String(linkedLc).trim();
    if (linkedLot !== undefined) order.linkedLot = String(linkedLot).trim();

    if (marginPct !== undefined) {
      const parsedMargin = parseMarginPct(marginPct);
      if (Number.isNaN(parsedMargin)) {
        return res
          .status(400)
          .json({ message: "marginPct must be a valid number" });
      }
      order.marginPct = parsedMargin;
    }

    await order.save();

    const notification = await pushNotification({
      req,
      eventKey: "EXPORT_ORDER_UPDATED",
      title: `Order ${order.orderCode} → ${order.status}`,
      message: `${order.customerName} (${order.linkedLot || "unlinked"})`,
      module: "Trade",
      zone: "Dispatch",
      entityType: "ExportOrder",
      entityId: order._id,
      entityCode: order.orderCode,
      severity: order.status === "Shipped" ? "success" : "info",
    });

    return res.json({ order, notification });
  } catch (error) {
    return res.status(400).json({
      message: "Failed to update export order",
      error: error.message,
    });
  }
};

module.exports = {
  getExportOrders,
  createExportOrder,
  updateExportOrderStatus,
};
