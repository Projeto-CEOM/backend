const express = require("express");
const router = express.Router();
const userController = require("../controllers/UserController");
const requireRole = require("../middlewares/RequireRole");
const { USER_MANAGER_ROLES } = require("../utils/roles");

// Usuário só é cadastrado/editado por admin ou owner — editor e viewer não
// entram aqui. O escopo é sempre o tenant da requisição.
router.use(requireRole(...USER_MANAGER_ROLES));

router.post("/", userController.create);
router.get("/", userController.findAll);
router.get("/:id", userController.findById);
router.put("/:id", userController.update);
router.delete("/:id", userController.remove);
router.post("/telegram/verify/start", userController.startTelegramVerification);

module.exports = router;
