const express = require("express");
const router = express.Router();
const healthController = require("../controllers/HealthController");

router.get("/", healthController.check);

module.exports = router;
