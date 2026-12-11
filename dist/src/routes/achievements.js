"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const achievements_1 = require("../controllers/achievements");
const router = (0, express_1.Router)();
router.get("/", achievements_1.getAchievements);
router.get("/:id", achievements_1.getAchievement);
router.post("/", achievements_1.createAchievement);
router.patch("/:id", achievements_1.updateAchievement);
// get achievements by user id
router.get("/user/:id", achievements_1.getAchievementsByUserId);
exports.default = router;
