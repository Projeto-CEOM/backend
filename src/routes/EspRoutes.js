const express = require("express");
const router = express.Router();
const espController = require("../controllers/EspController");
const requireRole = require("../middlewares/RequireRole");
const { WRITER_ROLES } = require("../utils/roles");

const canWrite = requireRole(...WRITER_ROLES);

router.get("/", espController.findAll);
router.get("/:id", espController.findById);
router.post("/", canWrite, espController.create);
router.put("/:id", canWrite, espController.update);
router.delete("/:id", canWrite, espController.remove);

module.exports = router;
