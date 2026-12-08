const serverless = require("serverless-http");
const { createApp, mongoose } = require("../server");

const functionPrefix = "/.netlify/functions/rbac";
const writeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
let ready;
let dispatch;
mongoose.set("transactionAsyncLocalStorage", true);

function jsonError(statusCode, code, message) {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    body: JSON.stringify({ error: { code, message } }),
  };
}

async function initialize() {
  await mongoose.connect(process.env.MONGODB_URI, { maxPoolSize: 5, serverSelectionTimeoutMS: 8_000 });
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
  const lock = mongoose.connection.collection("rbac_runtime");
  try {
    await lock.updateOne({ _id: "writer" }, { $setOnInsert: { revision: 0 } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  return lock;
}

function removePrefix(url) {
  if (!url || !url.startsWith(functionPrefix + "/")) return url;
  return url.slice(functionPrefix.length);
}

class RollbackResponse extends Error {
  constructor(response) {
    super("Abort transaction for an unsuccessful HTTP request");
    this.response = response;
  }
}

async function mutate(lock, event, context) {
  try {
    return await mongoose.connection.transaction(async (session) => {
      // Ghi cùng một bản ghi trước khi kiểm tra quyền để các instance tranh chấp trong MongoDB.
      await lock.updateOne({ _id: "writer" }, { $inc: { revision: 1 } }, { session });
      const response = await dispatch(event, context);
      if (response.statusCode >= 400) throw new RollbackResponse(response);
      return response;
    });
  } catch (error) {
    if (error instanceof RollbackResponse) return error.response;
    throw error;
  }
}

module.exports.handler = async function handler(event, context) {
  const { MONGODB_URI, JWT_SECRET } = process.env;
  const tokenTtl = Number(process.env.ACCESS_TOKEN_TTL || 3600);
  if (!MONGODB_URI || !JWT_SECRET || !Number.isSafeInteger(tokenTtl) || tokenTtl < 1) {
    return jsonError(503, "CONFIGURATION_REQUIRED", "API chưa có cấu hình kết nối hợp lệ.");
  }
  if (!dispatch) {
    const origins = (process.env.CORS_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
    dispatch = serverless(createApp({ jwtSecret: JWT_SECRET, tokenTtl, origins }));
  }
  const path = removePrefix(event.path);
  const rawPath = removePrefix(event.rawPath);
  const request = { ...event, ...(path ? { path } : {}), ...(rawPath ? { rawPath } : {}) };
  if (context) context.callbackWaitsForEmptyEventLoop = false;
  let lock;
  try {
    ready ||= initialize();
    lock = await ready;
  } catch (error) {
    ready = null;
    console.error("Database unavailable", error.name);
    return jsonError(503, "DATABASE_UNAVAILABLE", "Máy chủ chưa kết nối được MongoDB.");
  }
  const method = event.httpMethod || event.requestContext?.http?.method;
  const route = rawPath || path;
  try {
    const response = writeMethods.has(method) && !(method === "POST" && route === "/api/v1/auth/tokens")
      ? await mutate(lock, request, context)
      : await dispatch(request, context);
    response.headers = { ...response.headers, "cache-control": "no-store" };
    return response;
  } catch (error) {
    console.error("Function error", error.name);
    return jsonError(500, "INTERNAL_ERROR", "Đã có lỗi phía máy chủ.");
  }
};
