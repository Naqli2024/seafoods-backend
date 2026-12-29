require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const cookieParser = require("cookie-parser");
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const vendorRoutes = require("./routes/vendorRoutes");

const app = express();

app.use(
  cors({
    origin: ["http://localhost:3000"],
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));

// Health check for Electron offline/online detection & load balancers
app.get("/api/health", (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? "ok" : "degraded",
    dbConnected: dbReady,
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/dashboard", require("./routes/ceoDashboardRoutes"));
app.use("/api/vendors", vendorRoutes);
app.use("/api/vendor-rates", require("./routes/dailyRateRoutes"));
app.use("/api/monthly-rates", require("./routes/monthlyRateRoutes"));
app.use("/api/purchase-lots", require("./routes/purchaseLotRoutes"));
app.use("/api/vendor-payouts", require("./routes/vendorPayoutRoutes"));
app.use("/api/vendor-summary", require("./routes/vendorSummaryRoutes"));
app.use("/api/batches", require("./routes/batchRoutes"));
app.use("/api/export-orders", require("./routes/exportOrderRoutes"));
app.use("/api/gate-pass", require("./routes/gatePassRoutes"));
app.use("/api/zone-map", require("./routes/zoneMapRoutes"));
app.use("/api/notifications", require("./routes/notificationRoutes"));

app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  app.listen(PORT, () => {
    console.log(`BIZOOP API listening on ${PORT}`);
  });
});
