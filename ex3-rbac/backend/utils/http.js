const mongoose = require("mongoose");

class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const detail = (field, issue, message) => ({ field, issue, message });
const problem = (status, code, message, details) => { throw new HttpError(status, code, message, details); };
const validId = (value) => typeof value === "string" && mongoose.isObjectIdOrHexString(value);
const own = (value, field) => Object.hasOwn(value, field);

function invalidBody(details) {
  if (details.length) problem(400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);
}

function parseBody(value, allowed) {
  if (value === undefined) return { body: {}, details: [] };
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    invalidBody([detail("body", "INVALID_TYPE", "Body phải là một đối tượng JSON.")]);
  }
  const details = Object.keys(value).filter((field) => !allowed.includes(field))
    .map((field) => detail(field, "FIELD_NOT_ALLOWED", "Trường này không được phép gửi lên."));
  return { body: value, details };
}

function queryError(details) {
  if (details.length) problem(400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", details);
}

function paging(query, sortable, defaultSort, details) {
  function positive(field, fallback, max) {
    if (!own(query, field)) return fallback;
    const raw = query[field];
    const value = Number(raw);
    if (typeof raw !== "string" || !/^[0-9]+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > max) {
      details.push(detail(field, "OUT_OF_RANGE", field === "limit" ? "limit phải từ 1 đến 100." : "page phải là số nguyên dương."));
      return fallback;
    }
    return value;
  }
  const page = positive("page", 1, Math.floor(Number.MAX_SAFE_INTEGER / 100));
  const limit = positive("limit", 10, 100);
  const sort = {};
  const rawSort = query.sort ?? defaultSort;
  const parts = typeof rawSort === "string" ? rawSort.split(",").map((part) => part.trim()) : [""];
  for (const part of parts) {
    const field = part.replace(/^-/, "");
    if (!sortable.includes(field)) details.push(detail("sort", "FIELD_NOT_SORTABLE", "Không thể sắp xếp theo trường đã chọn."));
    else sort[field] = part.startsWith("-") ? -1 : 1;
  }
  return { page, limit, skip: (page - 1) * limit, sort: { ...sort, _id: 1 } };
}

function search(query, fields, details) {
  if (!own(query, "q")) return {};
  if (typeof query.q !== "string" || query.q.trim().length < 2) {
    details.push(detail("q", "INVALID_VALUE", "Từ khóa phải có ít nhất 2 ký tự."));
    return {};
  }
  const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return { $or: fields.map((field) => ({ [field]: { $regex: escaped, $options: "i" } })) };
}

function pageResult(data, page, limit, totalItems) {
  return { data, meta: { page, limit, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)) } };
}

const collection = (data) => ({ data, meta: { totalItems: data.length } });
const roleSummary = (role) => ({ id: String(role._id), code: role.code, name: role.name });
const permissionView = ({ code, resource, action, description }) => ({ code, resource, action, description });

function userView(user) {
  return {
    id: String(user._id), email: user.email, fullName: user.fullName,
    phone: user.phone ?? null, status: user.status,
    roles: (user.roles || []).filter((role) => role?.code).map(roleSummary),
    lastLoginAt: user.lastLoginAt ?? null, createdAt: user.createdAt, updatedAt: user.updatedAt,
  };
}

function roleView(role, userCount) {
  return {
    ...roleSummary(role), description: role.description ?? null, isSystem: role.isSystem,
    permissions: [...role.permissions], userCount, createdAt: role.createdAt, updatedAt: role.updatedAt,
  };
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.type === "entity.parse.failed") {
    error = new HttpError(400, "MALFORMED_JSON", "Body không phải JSON hợp lệ.");
  } else if (error.type === "entity.too.large") {
    error = new HttpError(413, "PAYLOAD_TOO_LARGE", "Nội dung gửi lên quá lớn.");
  } else if (error.code === 11000) {
    error = error.keyPattern?.email || own(error.keyValue || {}, "email")
      ? new HttpError(409, "EMAIL_ALREADY_EXISTS", "Email đã được sử dụng.")
      : new HttpError(409, "ROLE_CODE_EXISTS", "Mã vai trò đã được sử dụng.");
  } else if (error instanceof mongoose.Error.ValidationError) {
    const details = Object.values(error.errors).map((item) =>
      detail(item.path, item.kind === "required" ? "REQUIRED" : "INVALID_VALUE", "Giá trị không hợp lệ."));
    error = new HttpError(400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);
  }
  if (!(error instanceof HttpError)) {
    console.error("API error", error?.name);
    error = new HttpError(500, "INTERNAL_ERROR", "Đã có lỗi phía máy chủ.");
  }
  const body = { code: error.code, message: error.message };
  if (error.details?.length) body.details = error.details;
  return res.status(error.status).json({ error: body });
}

module.exports = {
  HttpError, detail, problem, validId, own, invalidBody, parseBody, queryError, paging,
  search, pageResult, collection, userView, roleView, roleSummary, permissionView, errorHandler,
};
