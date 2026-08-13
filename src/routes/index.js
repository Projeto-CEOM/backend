const express = require("express");
const router = express.Router();
const authMiddleware = require("../middlewares/authMiddleware");

router.use("/auth", require("./authRoutes"));
router.use(authMiddleware);
router.use("/rooms", require("./roomRoutes"));

module.exports = router;
