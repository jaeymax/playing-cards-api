import { Router } from "express";
import {
  createAchievement,
  getAchievement,
  getAchievements,
  getAchievementsByUserId,
  updateAchievement,
} from "../controllers/achievements";

const router = Router();

router.get("/", getAchievements);
router.get("/:id", getAchievement);
router.post("/", createAchievement);
router.patch("/:id", updateAchievement);
// get achievements by user id
router.get("/user/:id", getAchievementsByUserId);

export default router;
