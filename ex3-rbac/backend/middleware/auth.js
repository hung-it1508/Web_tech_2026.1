const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { problem, validId } = require("../utils/http");

function guard(permission, handler) {
  return async function authorized(req, res) {
    const header = req.get("Authorization");
    if (!header) problem(401, "UNAUTHENTICATED", "Thiếu access token.");
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) problem(401, "INVALID_TOKEN", "Access token không hợp lệ.");

    let payload;
    try {
      payload = jwt.verify(match[1], req.app.locals.jwtSecret, { algorithms: ["HS256"] });
    } catch (error) {
      if (error.name === "TokenExpiredError") problem(401, "TOKEN_EXPIRED", "Access token đã hết hạn.");
      problem(401, "INVALID_TOKEN", "Access token không hợp lệ.");
    }
    if (!validId(payload?.sub)) problem(401, "INVALID_TOKEN", "Access token không hợp lệ.");

    const user = await User.findOne({ _id: payload.sub, status: "active" }).populate("roles");
    if (!user) problem(401, "INVALID_TOKEN", "Phiên đăng nhập không còn hiệu lực.");
    const permissions = new Set(user.roles.flatMap((role) => role.permissions));
    if (permission && !permissions.has(permission)) problem(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");

    req.user = user;
    req.permissions = permissions;
    return handler(req, res);
  };
}

// Các thay đổi được kiểm tra và ghi tuần tự trong cùng tiến trình.
function serializeWrites() {
  let pending = Promise.resolve();
  return function write(permission, handler) {
    const authorized = guard(permission, handler);
    return async function queued(req, res) {
      const previous = pending;
      let release;
      pending = new Promise((resolve) => { release = resolve; });
      try {
        await previous;
        await authorized(req, res);
      } finally {
        release();
      }
    };
  };
}

module.exports = { guard, serializeWrites };
