const { Router } = require("express");
const Permission = require("../models/Permission");
const { guard } = require("../middleware/auth");
const { detail, own, queryError, collection, permissionView } = require("../utils/http");

const router = Router();
router.get("/", guard("permissions:read", async (req, res) => {
  const filter = {};
  if (own(req.query, "resource")) {
    const { resource } = req.query;
    if (typeof resource !== "string" || !resource.trim()) {
      queryError([detail("resource", "INVALID_VALUE", "resource phải là chuỗi khác rỗng.")]);
    }
    filter.resource = resource.trim();
  }
  const permissions = await Permission.find(filter).sort({ resource: 1, code: 1 }).lean();
  res.json(collection(permissions.map(permissionView)));
}));

module.exports = router;
