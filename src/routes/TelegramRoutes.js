const express = require("express");
const router = express.Router();
const telegramContactController = require("../controllers/TelegramContactController");
const requireRole = require("../middlewares/RequireRole");
const { WRITER_ROLES } = require("../utils/roles");

const canWrite = requireRole(...WRITER_ROLES);

router.get("/", telegramContactController.findAll);
router.get("/room/:roomId", telegramContactController.findByRoom);
router.get("/:id", telegramContactController.findById);

router.post("/", canWrite, telegramContactController.create);
router.put("/:id", canWrite, telegramContactController.update);
router.delete("/:id", canWrite, telegramContactController.remove);

router.post("/:id/rooms", canWrite, telegramContactController.linkRoom);
router.delete("/:id/rooms/:roomId", canWrite, telegramContactController.unlinkRoom);

router.post("/create-group", canWrite, telegramContactController.createGroup);

module.exports = router;