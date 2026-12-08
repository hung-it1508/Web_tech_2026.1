const User = require("../models/User");
const Role = require("../models/Role");
const Permission = require("../models/Permission");
const { detail, invalidBody, problem, validId } = require("./http");

const live = { $ne: "deleted" };
const sameId = (a, b) => String(a) === String(b);

async function getUser(id) {
  const user = validId(id) && await User.findOne({ _id: id, status: live }).populate("roles");
  if (!user) problem(404, "USER_NOT_FOUND", "Người dùng không tồn tại.");
  return user;
}

async function getRole(id) {
  const role = validId(id) && await Role.findById(id);
  if (!role) problem(404, "ROLE_NOT_FOUND", "Vai trò không tồn tại.");
  return role;
}

function forbidSelf(actor, target) {
  if (sameId(actor._id, target._id)) problem(403, "SELF_ACTION_FORBIDDEN", "Bạn không thể tự khóa, tự xóa hoặc tự gỡ vai trò.");
}

function requireOwned(codes, permissions) {
  if (codes.some((code) => !permissions.has(code))) problem(403, "PRIVILEGE_ESCALATION", "Thao tác chứa quyền ngoài phạm vi của bạn.");
}

async function keepActiveAdmin(target, removingRole = null) {
  if (target.status !== "active") return;
  const admin = target.roles.find((role) => role.code === "super-admin");
  if (!admin || (removingRole && !sameId(admin._id, removingRole._id))) return;
  const another = await User.exists({ _id: { $ne: target._id }, status: "active", roles: admin._id });
  if (!another) problem(409, "LAST_SUPER_ADMIN", "Cần giữ ít nhất một quản trị viên tối cao đang hoạt động.");
}

function rejectSystem(role) {
  if (role.isSystem) problem(409, "SYSTEM_ROLE_PROTECTED", "Vai trò hệ thống được bảo vệ.");
}

async function resolvePermissions(value) {
  if (!Array.isArray(value) || value.some((code) => typeof code !== "string")) {
    invalidBody([detail("permissions", "INVALID_TYPE", "permissions phải là mảng mã quyền.")]);
  }
  const codes = [...new Set(value)];
  const found = await Permission.distinct("code", { code: { $in: codes } });
  const known = new Set(found);
  const missing = codes.filter((code) => !known.has(code));
  if (missing.length) {
    problem(400, "PERMISSION_NOT_FOUND", "Có mã quyền không tồn tại.",
      missing.map((code) => detail("permissions", "NOT_FOUND", "Không tìm thấy quyền " + code + ".")));
  }
  return codes;
}

const userCount = (role) => User.countDocuments({ roles: role._id, status: live });

module.exports = { live, sameId, getUser, getRole, forbidSelf, requireOwned, keepActiveAdmin, rejectSystem, resolvePermissions, userCount };
