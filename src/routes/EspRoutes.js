const express = require("express");
const router = express.Router();
const espController = require("../controllers/EspController");
const requireRole = require("../middlewares/RequireRole");
const { WRITER_ROLES } = require("../utils/roles");
const scanController = require("../controllers/ScanController");
const changeController = require("../controllers/ChangeController");

const canWrite = requireRole(...WRITER_ROLES);

router.get("/", espController.findAll);
router.get("/:id", espController.findById);
router.post("/", canWrite, espController.create);
router.put("/:id", canWrite, espController.update);
router.delete("/:id", canWrite, espController.remove);
router.post("/:id/scan", canWrite, scanController.request);
router.get("/:id/scan", scanController.status);
router.delete("/:id/scan", canWrite, scanController.clear);
router.post("/:id/troca", canWrite, changeController.request);
router.get("/:id/troca", changeController.status);
router.delete("/:id/troca", canWrite, changeController.clear);

module.exports = router;
