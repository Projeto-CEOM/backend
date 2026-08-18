const express = require("express");
const router = express.Router();
const sensorReadingController = require("../controllers/SensorReadingController");

router.post("/", sensorReadingController.create);
router.get("/", sensorReadingController.findAll);

module.exports = router;
