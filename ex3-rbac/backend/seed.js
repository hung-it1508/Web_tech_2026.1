require("dotenv").config({ quiet: true });
const { readFile } = require("node:fs/promises");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");
const Role = require("./models/Role");
const Permission = require("./models/Permission");

const catalog = [
  ["users:read", "Xem người dùng"],
  ["users:create", "Tạo người dùng"],
  ["users:update", "Sửa người dùng, khóa và mở khóa"],
  ["users:delete", "Xóa người dùng"],
  ["roles:read", "Xem vai trò và quyền của vai trò"],
  ["roles:create", "Tạo vai trò"],
  ["roles:update", "Sửa vai trò và quyền của vai trò"],
  ["roles:delete", "Xóa vai trò"],
  ["roles:assign", "Gán và gỡ vai trò của người dùng"],
  ["permissions:read", "Xem danh mục quyền"],
].map(([code, description]) => {
  const [resource, action] = code.split(":");
  return { code, resource, action, description };
});

const builtinRoles = [
  ["super-admin", "Quản trị viên tối cao", catalog.map((p) => p.code)],
  ["user-manager", "Quản lý người dùng", ["users:read", "users:create", "users:update", "roles:read", "roles:assign", "permissions:read"]],
  ["auditor", "Kiểm toán viên", ["users:read", "roles:read", "permissions:read"]],
  ["member", "Thành viên", []],
].map(([code, name, permissions]) => ({ code, name, isSystem: true, permissions }));

const customRole = {
  code: "tro-giang", name: "Trợ giảng", isSystem: false,
  description: "Hỗ trợ xem danh sách người dùng", permissions: ["users:read"],
};

const demoUsers = [
  ["admin", "Nguyễn Minh Anh", "super-admin"], ["manager", "Trần Hoàng Nam", "user-manager"],
  ["auditor", "Phạm Thu Hà", "auditor"], ["member", "Lê Khánh Linh", "member"],
  ["tuan", "Vũ Anh Tuấn", "tro-giang"], ["khanh", "Đặng Bảo Khánh", "member"],
  ["hoai", "Đỗ Minh Hoài", "member", "locked"], ["ngoc", "Nguyễn Quỳnh Ngọc", "member"],
].map(([handle, fullName, role, status = "active"]) => ({
  email: handle + "@example.com", fullName, roles: [role], status, password: "Demo@2026",
}));

async function seedInput() {
  const file = process.env.SEED_USERS_FILE;
  const rows = file ? JSON.parse(await readFile(file, "utf8")) : demoUsers;
  if (!Array.isArray(rows) || !rows.length) throw new Error("Danh sách seed phải là mảng người dùng khác rỗng.");
  const known = new Set([...builtinRoles, customRole].map((role) => role.code));
  const emails = new Set();
  for (const row of rows) {
    if (!row || typeof row.email !== "string" || !/^\S+@\S+\.\S+$/.test(row.email.trim()) ||
        typeof row.fullName !== "string" || row.fullName.trim().length < 2 || row.fullName.trim().length > 100 ||
        typeof row.password !== "string" || !/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(row.password) || bcrypt.truncates(row.password) ||
        !Array.isArray(row.roles) || !row.roles.length || row.roles.some((code) => !known.has(code)) ||
        !["active", "locked"].includes(row.status || "active") ||
        (row.phone != null && (typeof row.phone !== "string" || !/^\+[1-9]\d{7,14}$/.test(row.phone)))) {
      throw new Error("Có dòng seed thiếu trường hoặc có thông tin không đúng định dạng.");
    }
    const email = row.email.trim().toLowerCase();
    if (emails.has(email)) throw new Error("Danh sách seed có email trùng.");
    emails.add(email);
  }
  if (!rows.some((row) => (row.status || "active") === "active" && row.roles.includes("super-admin"))) {
    throw new Error("Dữ liệu seed cần ít nhất một super-admin đang hoạt động.");
  }
  return rows;
}

async function seed() {
  if (!process.env.MONGODB_URI) throw new Error("Hãy điền MONGODB_URI trước khi seed.");
  const rows = await seedInput();
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
  try {
    await Promise.all([Permission.init(), Role.init(), User.init()]);
    await Permission.bulkWrite(catalog.map((permission) => ({
      updateOne: { filter: { code: permission.code }, update: { $set: permission }, upsert: true },
    })));

    for (const fields of builtinRoles) {
      const role = await Role.findOne({ code: fields.code }) || new Role(fields);
      if (!role.isSystem) throw new Error("Mã " + fields.code + " đang được dùng bởi vai trò tùy chỉnh.");
      role.set({ name: fields.name, permissions: fields.permissions });
      await role.save();
    }
    if (!await Role.exists({ code: customRole.code })) await Role.create(customRole);
    const roles = await Role.find({ code: { $in: [...builtinRoles, customRole].map((r) => r.code) } }).lean();
    const ids = new Map(roles.map((role) => [role.code, role._id]));

    let created = 0;
    const seededAt = Date.now();
    for (const [index, row] of rows.entries()) {
      const email = row.email.trim().toLowerCase();
      if (await User.exists({ email })) continue;
      await User.create({
        email, fullName: row.fullName.trim(), phone: row.phone ?? null,
        passwordHash: await bcrypt.hash(row.password, 10), status: row.status || "active",
        roles: [...new Set(row.roles)].map((code) => ids.get(code)),
        createdAt: new Date(seededAt - index * 60_000),
      });
      created += 1;
    }
    console.log("Seed hoàn tất. Số quyền: " + catalog.length + ", số tài khoản mới: " + created + ".");
  } finally {
    await mongoose.disconnect();
  }
}

async function main() {
  try { await seed(); }
  catch (error) { console.error("Lỗi seed.", error.name, error.name === "Error" ? error.message : ""); process.exitCode = 1; }
}

main();
