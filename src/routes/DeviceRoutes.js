const express = require("express");
const router = express.Router();
const { apiKeyContext } = require("../middlewares/ApiKeyMiddleware");
const scanController = require("../controllers/ScanController");
const deviceController = require("../controllers/DeviceController");

router.use(apiKeyContext);

router.get("/:espId/config", deviceController.config);
router.get("/:espId/pendentes", deviceController.pendentes);
router.post("/:espId/sensores/:port/resultado", deviceController.resultado);
router.post("/:espId/scan/resultado", scanController.resultado);

module.exports = router;