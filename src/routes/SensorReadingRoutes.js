const express = require("express");
const router = express.Router();
const sensorReadingController = require("../controllers/SensorReadingController");
const authMiddleware = require("../middlewares/AuthMiddleware");
const tenantContext = require("../middlewares/TenantContext");
const requireRole = require("../middlewares/RequireRole");
const { apiKeyOr } = require("../middlewares/ApiKeyMiddleware");
const { WRITER_ROLES } = require("../utils/roles");

// POST: dispositivo manda x-api-key (identifica o tenant); um usuário logado
// que possa escrever também consegue postar leitura pelo JWT.
router.post(
  "/",
  apiKeyOr(authMiddleware, tenantContext, requireRole(...WRITER_ROLES)),
  sensorReadingController.create,
);

router.get(
  "/summary",
  authMiddleware,
  tenantContext,
  sensorReadingController.summary,
);

router.get("/", authMiddleware, tenantContext, sensorReadingController.findAll);

module.exports = router;
