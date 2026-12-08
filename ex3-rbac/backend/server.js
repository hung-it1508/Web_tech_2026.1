require("dotenv").config({ quiet: true });
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const User = require("./models/User");
const Role = require("./models/Role");
const Permission = require("./models/Permission");
const { serializeWrites } = require("./middleware/auth");
const auth = require("./routes/auth");
const users = require("./routes/users");
const roles = require("./routes/roles");
const permissions = require("./routes/permissions");
const { problem, errorHandler } = require("./utils/http");

function createApp({ jwtSecret, tokenTtl, origins }) {
  const app = express();
  app.disable("x-powered-by");
  Object.assign(app.locals, { jwtSecret, tokenTtl });
  const allowedOrigins = new Set(origins);
  app.use(cors({
    origin(origin, callback) { callback(null, !origin || allowedOrigins.has(origin)); },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type"],
    exposedHeaders: ["Location"],
  }));
  app.use(express.json({ limit: "100kb" }));

  const write = serializeWrites();
  app.use("/api/v1", auth);
  app.use("/api/v1/users", users(write));
  app.use("/api/v1/roles", roles(write));
  app.use("/api/v1/permissions", permissions);
  app.use((req, res) => problem(404, "ENDPOINT_NOT_FOUND", "Endpoint không tồn tại."));
  app.use(errorHandler);
  return app;
}

async function start() {
  const { MONGODB_URI, JWT_SECRET } = process.env;
  if (!MONGODB_URI || !JWT_SECRET) throw new Error("Hãy điền MONGODB_URI và JWT_SECRET.");
  const port = Number(process.env.PORT || 3001);
  const tokenTtl = Number(process.env.ACCESS_TOKEN_TTL || 3600);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT phải là số nguyên từ 1 đến 65535.");
  if (!Number.isSafeInteger(tokenTtl) || tokenTtl < 1) throw new Error("ACCESS_TOKEN_TTL phải là số giây nguyên dương.");
  const origins = (process.env.CORS_ORIGINS || "http://localhost:5500,http://127.0.0.1:5500")
    .split(",").map((origin) => origin.trim()).filter(Boolean);

  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
  await Promise.all([User.init(), Role.init(), Permission.init()]);
  const app = createApp({ jwtSecret: JWT_SECRET, tokenTtl, origins });
  await new Promise((resolve, reject) => {
    const server = app.listen(port, "127.0.0.1", resolve);
    server.once("error", reject);
  });
  console.log("RBAC API sẵn sàng tại http://localhost:" + port + "/api/v1");
}

if (require.main === module) {
  async function main() {
    try { await start(); }
    catch (error) {
      console.error("Không khởi động được API.", error instanceof mongoose.Error ? error.name : error.message);
      await mongoose.disconnect();
      process.exitCode = 1;
    }
  }
  main();
}

module.exports = { createApp, mongoose };
