const express = require("express");
const router = express.Router();
const authMiddleware = require("../middlewares/AuthMiddleware");

router.use("/health", require("./HealthRoutes"));
router.use("/auth", require("./AuthRoutes"));
// router.use(authMiddleware);
router.use("/rooms", require("./RoomRoutes"));
router.use("/sensor", require("./SensorRoutes"));
router.use("/readings", require("./SensorReadingRoutes"));
router.use("/alerts", require("./AlertRoutes"));
router.use("/telegram", require("./TelegramRoutes"));

module.exports = router;
