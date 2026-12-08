const { Router } = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { guard } = require("../middleware/auth");
const { detail, invalidBody, parseBody, problem, userView } = require("../utils/http");

const router = Router();

router.post("/auth/tokens", async (req, res) => {
  const { body, details } = parseBody(req.body, ["grantType", "email", "password"]);
  if (body.grantType !== "password") details.push(detail("grantType", "UNSUPPORTED", "grantType phải là password."));
  if (typeof body.email !== "string" || !body.email.trim()) details.push(detail("email", "REQUIRED", "Cần nhập email."));
  if (typeof body.password !== "string" || !body.password) details.push(detail("password", "REQUIRED", "Cần nhập mật khẩu."));
  invalidBody(details);

  const user = await User.findOne({ email: body.email.trim().toLowerCase(), status: { $ne: "deleted" } }).select("+passwordHash");
  if (!user || bcrypt.truncates(body.password) || !await bcrypt.compare(body.password, user.passwordHash)) {
    problem(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  }
  if (user.status === "locked") problem(403, "ACCOUNT_LOCKED", "Tài khoản đã bị khóa.");
  const touched = await User.updateOne({ _id: user._id, status: "active" }, { $set: { lastLoginAt: new Date() } });
  if (!touched.matchedCount) problem(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");

  const { jwtSecret, tokenTtl } = req.app.locals;
  const accessToken = jwt.sign({ sub: String(user._id) }, jwtSecret, { algorithm: "HS256", expiresIn: tokenTtl });
  res.set("Cache-Control", "no-store").json({ tokenType: "Bearer", accessToken, expiresIn: tokenTtl });
});

router.get("/me", guard(null, (req, res) => {
  res.json({ ...userView(req.user), permissions: [...req.permissions].sort() });
}));

module.exports = router;
