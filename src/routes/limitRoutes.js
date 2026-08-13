const express = require("express");
const router = express.Router();
const controller = require("../controllers/limitController");

router.post("/", controller.create);
router.get("/", controller.findAll);
router.get("/:id", controller.findById);
router.get("/room/:room_id", controller.findByRoom);
router.put("/:id", controller.update);
router.delete("/:id", controller.remove);

module.exports = router;