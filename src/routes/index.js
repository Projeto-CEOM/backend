const express = require("express");
const router = express.Router();
router.use("/rooms", require("./roomRoutes"));

module.exports = router;