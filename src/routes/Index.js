const express = require("express");
const router = express.Router();
const authMiddleware = require("../middlewares/AuthMiddleware");

router.use("/auth", require("./AuthRoutes"));
// router.use(authMiddleware);
router.use("/rooms", require("./RoomRoutes"));
router.use("/sensor", require("./SensorRoutes"));

module.exports = router;
