const express = require("express");
const router = express.Router();
const sensorController = require("../controllers/SensorController");

router.post("/", sensorController.create);
router.get("/", sensorController.findAll);
router.get("/:id", sensorController.findById);
router.get("/room/:roomId", sensorController.findByRoom);
router.put("/:id", sensorController.update);
router.delete("/:id", sensorController.remove);

module.exports = router;
