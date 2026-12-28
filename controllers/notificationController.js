const Notification = require("../models/Notification");

// Reusable helper called by other controllers (non-blocking safe)
const pushNotification = async ({
  req,
  eventKey,
  title,
  message,
  module,
  zone,
  entityType,
  entityId,
  entityCode,
  severity = "info",
  meta = {},
}) => {
  try {
    const doc = await Notification.create({
      tenantId: req.user.tenantId,
      facilityId: req.user.facilityId || "PLANT-01",
      eventKey,
      title,
      message,
      module,
      zone,
      entityType,
      entityId,
      entityCode,
      severity,
      meta,
      actorId: req.user.id,
      readBy: [req.user.id], // optional: remove if actor should also see unread
    });
    return doc;
  } catch (err) {
    console.error("Notification write failed:", err.message);
    return null;
  }
};

// GET /api/notifications
const getNotifications = async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 30, 100);
    const items = await Notification.find({ tenantId: req.user.tenantId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    const unreadCount = items.filter(
      (n) => !(n.readBy || []).some((id) => String(id) === String(req.user.id))
    ).length;

    return res.json({ unreadCount, notifications: items });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to load notifications", error: error.message });
  }
};

// PATCH /api/notifications/:id/read
const markNotificationRead = async (req, res) => {
  try {
    const notif = await Notification.findOneAndUpdate(
      { _id: req.params.id, tenantId: req.user.tenantId },
      { $addToSet: { readBy: req.user.id } },
      { new: true }
    );
    if (!notif) return res.status(404).json({ message: "Notification not found" });
    return res.json({ notification: notif });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to mark read", error: error.message });
  }
};

// PATCH /api/notifications/read-all
const markAllNotificationsRead = async (req, res) => {
  try {
    await Notification.updateMany(
      { tenantId: req.user.tenantId, readBy: { $ne: req.user.id } },
      { $addToSet: { readBy: req.user.id } }
    );
    return res.json({ ok: true });
  } catch (error) {
    return res
      .status(400)
      .json({ message: "Failed to mark all read", error: error.message });
  }
};

module.exports = {
  pushNotification,
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};