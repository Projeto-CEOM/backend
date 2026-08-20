const express = require("express");
const router = express.Router();
const tenantController = require("../controllers/TenantController");
const requireRole = require("../middlewares/RequireRole");

// Só admin mexe em tenant (e todo admin nasce junto com um tenant).
router.use(requireRole("admin"));

router.post("/", tenantController.create);
router.get("/", tenantController.findAll);
router.get("/:id", tenantController.findById);
router.put("/:id", tenantController.update);
router.delete("/:id", tenantController.remove);
router.post("/:id/rotate-key", tenantController.rotateKey);

module.exports = router;
