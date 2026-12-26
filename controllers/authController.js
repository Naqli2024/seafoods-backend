const jwt = require("jsonwebtoken");
const User = require("../models/User");


const COOKIE_NAME = "bizoop_token";

const setAuthCookie = (res, token) => {
  const isProd = process.env.NODE_ENV === "production";
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: isProd ? "none" : "lax",
    secure: isProd, // true over HTTPS in production; false for http://localhost
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });
};

const signToken = (user) =>
  jwt.sign(
    {
      userId: user._id,
      tenantId: user.tenantId,
      facilityId: user.facilityId,
      role: user.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );

const register = async (req, res) => {
  try {
    const { tenantId, facilityId, name, userName, password, role } = req.body;

    if (!tenantId || !name || !userName || !password) {
      return res.status(400).json({
        message: "tenantId, name, userName, and password are required",
      });
    }

    const normalizedTenantId = String(tenantId).trim();
    const normalizedUserName = String(userName).toLowerCase().trim();

    const existing = await User.findOne({
      tenantId: normalizedTenantId,
      userName: normalizedUserName,
    });
    if (existing) {
      return res
        .status(409)
        .json({ message: "userName already exists in this tenant" });
    }

    const user = await User.create({
      tenantId: normalizedTenantId,
      facilityId: facilityId || "PLANT-01",
      name: String(name).trim(),
      userName: normalizedUserName,
      password,
      role: role || "Plant",
    });

    const token = signToken(user);
    setAuthCookie(res, token);
    return res.status(201).json({
      token,
      user: {
        id: user._id,
        tenantId: user.tenantId,
        facilityId: user.facilityId,
        name: user.name,
        userName: user.userName,
        role: user.role,
      },
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Registration failed", error: error.message });
  }
};

const login = async (req, res) => {
  try {
    const { userName, password } = req.body;

    if (!userName || !password) {
      return res.status(400).json({
        message: "userName and password are required",
      });
    }

    const normalizedUserName = String(userName).toLowerCase().trim();

    const user = await User.findOne({
      userName: normalizedUserName,
      isActive: true,
    }).select("+password");

    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const token = signToken(user);
    setAuthCookie(res, token);
    return res.json({
      token,
      user: {
        id: user._id,
        tenantId: user.tenantId,
        facilityId: user.facilityId,
        name: user.name,
        userName: user.userName,
        role: user.role,
      },
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Login failed", error: error.message });
  }
};

const logout = async (req, res) => {
  const isProd = process.env.NODE_ENV === "production";
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
    path: "/",
  });
  return res.json({ message: "Logged out" });
};

const me = async (req, res) => {
  return res.json({ user: req.user });
};

module.exports = { register, login, logout, me };