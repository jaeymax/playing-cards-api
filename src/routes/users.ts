import { Router } from "express";
import { getUserProfileByUsername, getUserProfile, getUsers, updateUserProfile, checkUsernameAvailability } from "../controllers/users";
import authMiddleware from "../middlewares/authMiddleware";

const router = Router();

// Protected route for getting own profile - should come first
router.get("/me", authMiddleware, getUserProfile);
router.get('/', getUsers);
router.get("/check-username", authMiddleware, checkUsernameAvailability);

// Generic routes for any user ID - should come after specific routes
router.get("/:username", getUserProfileByUsername);
router.patch("/:id", authMiddleware, updateUserProfile);

export default router;
