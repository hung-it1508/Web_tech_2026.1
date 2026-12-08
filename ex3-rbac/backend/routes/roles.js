const { Router } = require("express");
const Role = require("../models/Role");
const Permission = require("../models/Permission");
const { guard } = require("../middleware/auth");
const { detail, problem, own, invalidBody, parseBody, queryError, paging, search, pageResult, collection, roleView, permissionView } = require("../utils/http");
const { getRole, rejectSystem, requireOwned, resolvePermissions, userCount } = require("../utils/rbac");

function metadata(body, details, creating = false) {
  const values = {};
  if (creating || own(body, "name")) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 100) details.push(detail("name", "INVALID_VALUE", "Tên vai trò phải có từ 2 đến 100 ký tự."));
    else values.name = name;
  }
  if (own(body, "description")) {
    if (body.description === null || typeof body.description === "string") values.description = body.description?.trim() || null;
    else details.push(detail("description", "INVALID_TYPE", "Mô tả phải là chuỗi hoặc null."));
  }
  return values;
}

module.exports = function rolesRouter(write) {
  const router = Router();
  router.get("/", guard("roles:read", async (req, res) => {
    const details = [];
    const { page, limit, skip, sort } = paging(req.query, ["name", "code", "createdAt"], "name", details);
    const filter = search(req.query, ["name", "code"], details);
    queryError(details);
    const [roles, total] = await Promise.all([Role.find(filter).sort(sort).skip(skip).limit(limit).lean(), Role.countDocuments(filter)]);
    const data = await Promise.all(roles.map(async (role) => roleView(role, await userCount(role))));
    res.json(pageResult(data, page, limit, total));
  }));

  router.post("/", write("roles:create", async (req, res) => {
    const { body, details } = parseBody(req.body, ["code", "name", "description", "permissions"]);
    const values = metadata(body, details, true);
    if (typeof body.code !== "string" || !/^[a-z][a-z0-9-]{2,49}$/.test(body.code)) {
      details.push(detail("code", "INVALID_VALUE", "Mã vai trò phải bắt đầu bằng chữ thường và có 3–50 ký tự chữ thường, số hoặc gạch nối."));
    }
    invalidBody(details);
    const permissions = await resolvePermissions(own(body, "permissions") ? body.permissions : []);
    requireOwned(permissions, req.permissions);
    if (await Role.exists({ code: body.code })) problem(409, "ROLE_CODE_EXISTS", "Mã vai trò đã được sử dụng.");
    const role = await Role.create({ ...values, code: body.code, permissions });
    res.status(201).location("/api/v1/roles/" + role.id).json(roleView(role, 0));
  }));

  router.get("/:roleId", guard("roles:read", async (req, res) => {
    const role = await getRole(req.params.roleId);
    res.json(roleView(role, await userCount(role)));
  }));

  router.patch("/:roleId", write("roles:update", async (req, res) => {
    const role = await getRole(req.params.roleId);
    const { body, details } = parseBody(req.body, ["name", "description"]);
    const values = metadata(body, details);
    invalidBody(details);
    role.set(values);
    await role.save();
    res.json(roleView(role, await userCount(role)));
  }));

  router.delete("/:roleId", write("roles:delete", async (req, res) => {
    const role = await getRole(req.params.roleId);
    rejectSystem(role);
    if (await userCount(role)) problem(409, "ROLE_IN_USE", "Vai trò đang được gán cho người dùng.");
    await role.deleteOne();
    res.status(204).end();
  }));

  router.get("/:roleId/permissions", guard("roles:read", async (req, res) => {
    const role = await getRole(req.params.roleId);
    const permissions = await Permission.find({ code: { $in: role.permissions } }).sort({ resource: 1, code: 1 }).lean();
    res.json(collection(permissions.map(permissionView)));
  }));

  router.put("/:roleId/permissions", write("roles:update", async (req, res) => {
    const role = await getRole(req.params.roleId);
    rejectSystem(role);
    const { body, details } = parseBody(req.body, ["permissions"]);
    invalidBody(details);
    const permissions = await resolvePermissions(body.permissions);
    const before = new Set(role.permissions);
    const after = new Set(permissions);
    const changed = [...permissions.filter((code) => !before.has(code)), ...role.permissions.filter((code) => !after.has(code))];
    requireOwned(changed, req.permissions);
    role.permissions = permissions;
    await role.save();
    res.json(roleView(role, await userCount(role)));
  }));

  return router;
};
