const express = require("express");
const router = express.Router();
const authMiddleware = require("../middlewares/AuthMiddleware");
const tenantContext = require("../middlewares/TenantContext");

// Públicas
router.use("/health", require("./HealthRoutes"));
router.use("/auth", require("./AuthRoutes"));

// Ingestão do ESP32: autentica por api key do tenant (ou JWT). Fica antes do
// authMiddleware global porque resolve o tenant do seu próprio jeito.
router.use("/readings", require("./SensorReadingRoutes"));
router.use("/device", require("./DeviceRoutes"));

// Daqui para baixo, tudo exige JWT válido.
router.use(authMiddleware);

// Gestão de tenants é global (admin) e não depende de schema de tenant.
router.use("/tenants", require("./TenantRoutes"));

// Daqui para baixo, toda rota opera dentro de um schema de tenant (req.db).
router.use(tenantContext);

router.use("/users", require("./UserRoutes"));
router.use("/rooms", require("./RoomRoutes"));
router.use("/esp", require("./EspRoutes"));
router.use("/sensor", require("./SensorRoutes"));
router.use("/alerts", require("./AlertRoutes"));
router.use("/telegram", require("./TelegramRoutes"));

module.exports = router;
