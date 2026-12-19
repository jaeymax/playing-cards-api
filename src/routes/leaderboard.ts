import { Router } from "express";
import { getLeaderboard, getTopPlayers, getAllLeaderboards } from "../controllers/leaderboard";
import optionalAuthMiddleware from "../middlewares/optionalAuthMiddleware";

const router = Router();

router.get("/", getLeaderboard);
router.get("/all", optionalAuthMiddleware, getAllLeaderboards);
router.get('/topplayers', getTopPlayers);


export default router;
