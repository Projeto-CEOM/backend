const express = require("express");
const router = express.Router();
const roomLimitController = require("../controllers/RoomLimitController");
const requireRole = require("../middlewares/RequireRole");
const { WRITER_ROLES } = require("../utils/roles");

const canWrite = requireRole(...WRITER_ROLES);

router.get("/", roomLimitController.getRoomAndLimits);
router.get("/:id", roomLimitController.findLimitByRoom);
router.post("/", canWrite, roomLimitController.create);
router.put("/:id", canWrite, roomLimitController.update);
router.delete("/:id", canWrite, roomLimitController.remove);

module.exports = router;
