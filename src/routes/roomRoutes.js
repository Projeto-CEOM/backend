const express = require("express");
const router = express.Router();
const roomLimitController = require("../controllers/roomLimitController");

router.post("/", roomLimitController.create);
router.get("/", roomLimitController.getRoomAndLimits);
router.get("/:id", roomLimitController.findLimitByRoom);
router.put("/:id", roomLimitController.update);
router.delete("/:id", roomLimitController.remove);

module.exports = router;
