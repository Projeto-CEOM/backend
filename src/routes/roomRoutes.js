const express = require("express");
const router = express.Router();
const controller = require("../controllers/roomController");
const roomLimitController = require("../controllers/roomLimitController");

router.post("/", controller.create);
router.post("/roomLimit", roomLimitController.create);
router.get("/", controller.findAll);
router.get("/roomWithRules", roomLimitController.getRoomAndLimits);
router.get("/:id", controller.findById);
router.put("/:id", controller.update);
router.delete("/:id", controller.remove);

module.exports = router;
