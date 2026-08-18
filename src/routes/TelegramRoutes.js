const express = require("express");
const router = express.Router();
const telegramContactController = require("../controllers/TelegramContactController");

router.post("/", telegramContactController.create);
router.get("/", telegramContactController.findAll);
router.get("/room/:roomId", telegramContactController.findByRoom);
router.get("/:id", telegramContactController.findById);
router.put("/:id", telegramContactController.update);
router.delete("/:id", telegramContactController.remove);

router.post("/:id/rooms", telegramContactController.linkRoom);
router.delete("/:id/rooms/:roomId", telegramContactController.unlinkRoom);

module.exports = router;
