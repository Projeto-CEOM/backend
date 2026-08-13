const express = require("express");
const router = express.Router();
router.use("/rooms", require("./roomRoutes"));
router.use("/limits", require("./limitRoutes"));

module.exports = router;