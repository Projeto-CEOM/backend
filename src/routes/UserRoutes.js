const express = require("express");
const router = express.Router();
const userController = require("../controllers/UserController");
const requireRole = require("../middlewares/RequireRole");
const allowSelfOrRole = require("../middlewares/AllowSelfOrRole");
const { USER_MANAGER_ROLES } = require("../utils/roles");

router.post("/", requireRole(...USER_MANAGER_ROLES), userController.create);
router.get("/", requireRole(...USER_MANAGER_ROLES), userController.findAll);
router.post("/telegram-verification", userController.generateTelegramVerificationLink);

router.get(
  "/:id",
  allowSelfOrRole(...USER_MANAGER_ROLES),
  userController.findById,
);

router.put(
  "/:id",
  allowSelfOrRole(...USER_MANAGER_ROLES),
  userController.update,
);

router.delete(
  "/:id",
  requireRole(...USER_MANAGER_ROLES),
  userController.remove,
);

module.exports = router;
