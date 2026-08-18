const express = require("express");
const router = express.Router();
const alertLogController = require("../controllers/AlertLogController");

router.get("/", alertLogController.findAll);
router.get("/:id", alertLogController.findById);

module.exports = router;
