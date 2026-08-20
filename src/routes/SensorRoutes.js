const express = require("express");
const router = express.Router();
const sensorController = require("../controllers/SensorController");
const requireRole = require("../middlewares/RequireRole");
const { WRITER_ROLES } = require("../utils/roles");

const canWrite = requireRole(...WRITER_ROLES);

router.get("/", sensorController.findAll);
router.get("/room/:roomId", sensorController.findByRoom);
router.get("/:id", sensorController.findById);
router.post("/", canWrite, sensorController.create);
router.put("/:id", canWrite, sensorController.update);
router.delete("/:id", canWrite, sensorController.remove);

module.exports = router;
