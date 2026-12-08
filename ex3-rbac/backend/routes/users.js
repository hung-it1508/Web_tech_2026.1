const { Router } = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Role = require("../models/Role");
const { guard } = require("../middleware/auth");
const { detail, problem, validId, own, invalidBody, parseBody, queryError, paging, search, pageResult, collection, userView, roleSummary } = require("../utils/http");
const { live, getUser, getRole, forbidSelf, requireOwned, keepActiveAdmin } = require("../utils/rbac");

const emailPattern = /^\S+@\S+\.\S+$/;
const phonePattern = /^\+[1-9]\d{7,14}$/;
const passwordPattern = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const profileFields = ["fullName", "email", "phone"];

function profile(body, details, creating = false) {
  const values = {};
  for (const field of profileFields) {
    if (!own(body, field)) {
      if (creating && field !== "phone") details.push(detail(field, "REQUIRED", "Trường này là bắt buộc."));
      continue;
    }
    const raw = body[field];
    if (field === "phone" && (raw === null || (typeof raw === "string" && !raw.trim()))) {
      values.phone = null;
      continue;
    }
    if (typeof raw !== "string") {
      details.push(detail(field, "INVALID_TYPE", "Trường này phải là chuỗi."));
      continue;
    }
    const value = raw.trim();
    if (field === "email" && !emailPattern.test(value)) details.push(detail(field, "INVALID_VALUE", "Email không đúng định dạng."));
    if (field === "fullName" && (value.length < 2 || value.length > 100)) details.push(detail(field, "INVALID_VALUE", "Họ tên phải có từ 2 đến 100 ký tự."));
    if (field === "phone" && !phonePattern.test(value)) details.push(detail(field, "INVALID_VALUE", "Nhập số điện thoại theo E.164."));
    values[field] = field === "email" ? value.toLowerCase() : value;
  }
  return values;
}

async function uniqueEmail(email, except) {
  const filter = except ? { email, _id: { $ne: except } } : { email };
  if (await User.exists(filter)) problem(409, "EMAIL_ALREADY_EXISTS", "Email đã được sử dụng.");
}

module.exports = function usersRouter(write) {
  const router = Router();

  router.get("/", guard("users:read", async (req, res) => {
    const details = [];
    const { page, limit, skip, sort } = paging(req.query, ["fullName", "email", "createdAt", "lastLoginAt"], "-createdAt", details);
    const filter = { status: live, ...search(req.query, ["fullName", "email"], details) };
    if (own(req.query, "status")) {
      if (!["active", "locked"].includes(req.query.status)) details.push(detail("status", "INVALID_VALUE", "status phải là active hoặc locked."));
      else filter.status = req.query.status;
    }
    if (own(req.query, "roleId")) {
      if (!validId(req.query.roleId)) details.push(detail("roleId", "INVALID_VALUE", "roleId phải là ObjectId."));
      else filter.roles = req.query.roleId;
    }
    queryError(details);
    const [users, total] = await Promise.all([
      User.find(filter).sort(sort).skip(skip).limit(limit).populate("roles").lean(),
      User.countDocuments(filter),
    ]);
    res.json(pageResult(users.map(userView), page, limit, total));
  }));

  router.post("/", write("users:create", async (req, res) => {
    const { body, details } = parseBody(req.body, [...profileFields, "password", "roleIds"]);
    const values = profile(body, details, true);
    if (!own(body, "password")) details.push(detail("password", "REQUIRED", "Cần nhập mật khẩu."));
    else if (typeof body.password !== "string" || !passwordPattern.test(body.password) || bcrypt.truncates(body.password)) {
      details.push(detail("password", "WEAK_PASSWORD", "Mật khẩu có ít nhất 8 ký tự, gồm chữ hoa, số và ký tự đặc biệt, tối đa 72 byte."));
    }
    if (own(body, "roleIds") && (!Array.isArray(body.roleIds) || body.roleIds.some((id) => !validId(id)))) {
      details.push(detail("roleIds", "INVALID_VALUE", "roleIds phải là mảng ObjectId hợp lệ."));
    }
    invalidBody(details);

    let roles;
    if (body.roleIds?.length) {
      if (!req.permissions.has("roles:assign")) problem(403, "FORBIDDEN", "Gán vai trò cần quyền roles:assign.");
      const ids = [...new Set(body.roleIds.map((id) => id.toLowerCase()))];
      roles = await Role.find({ _id: { $in: ids } });
      if (roles.length !== ids.length) problem(400, "ROLE_NOT_FOUND", "Có vai trò không tồn tại.");
      requireOwned(roles.flatMap((role) => role.permissions), req.permissions);
    } else {
      const member = await Role.findOne({ code: "member" });
      if (!member) problem(409, "DEFAULT_ROLE_MISSING", "Chưa có vai trò mặc định member. Hãy chạy seed.");
      roles = [member];
    }
    await uniqueEmail(values.email);
    const user = await User.create({
      ...values, passwordHash: await bcrypt.hash(body.password, 10), roles: roles.map((role) => role._id),
    });
    await user.populate("roles");
    res.status(201).location("/api/v1/users/" + user.id).json(userView(user));
  }));

  router.get("/:userId", guard("users:read", async (req, res) => {
    res.json(userView(await getUser(req.params.userId)));
  }));

  router.patch("/:userId", write("users:update", async (req, res) => {
    const user = await getUser(req.params.userId);
    const { body, details } = parseBody(req.body, [...profileFields, "status"]);
    const values = profile(body, details);
    if (own(body, "status")) {
      if (!["active", "locked"].includes(body.status)) details.push(detail("status", "INVALID_VALUE", "status phải là active hoặc locked."));
      else values.status = body.status;
    }
    invalidBody(details);
    if (values.status === "locked" && user.status !== "locked") {
      forbidSelf(req.user, user);
      await keepActiveAdmin(user);
    }
    if (values.email && values.email !== user.email) await uniqueEmail(values.email, user._id);
    user.set(values);
    await user.save();
    res.json(userView(user));
  }));

  router.delete("/:userId", write("users:delete", async (req, res) => {
    const user = await getUser(req.params.userId);
    forbidSelf(req.user, user);
    await keepActiveAdmin(user);
    user.status = "deleted";
    await user.save();
    res.status(204).end();
  }));

  router.get("/:userId/roles", guard("users:read", async (req, res) => {
    const { roles } = await getUser(req.params.userId);
    res.json(collection(roles.map(roleSummary)));
  }));

  router.put("/:userId/roles/:roleId", write("roles:assign", async (req, res) => {
    const user = await getUser(req.params.userId);
    const role = await getRole(req.params.roleId);
    requireOwned(role.permissions, req.permissions);
    await User.updateOne({ _id: user._id }, { $addToSet: { roles: role._id } });
    res.status(204).end();
  }));

  router.delete("/:userId/roles/:roleId", write("roles:assign", async (req, res) => {
    const user = await getUser(req.params.userId);
    const role = await getRole(req.params.roleId);
    forbidSelf(req.user, user);
    requireOwned(role.permissions, req.permissions);
    await keepActiveAdmin(user, role);
    await User.updateOne({ _id: user._id }, { $pull: { roles: role._id } });
    res.status(204).end();
  }));

  return router;
};
