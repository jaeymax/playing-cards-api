"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const leaderboard_1 = require("../controllers/leaderboard");
const optionalAuthMiddleware_1 = __importDefault(require("../middlewares/optionalAuthMiddleware"));
const router = (0, express_1.Router)();
router.get("/", leaderboard_1.getLeaderboard);
router.get("/all", optionalAuthMiddleware_1.default, leaderboard_1.getAllLeaderboards);
router.get('/topplayers', leaderboard_1.getTopPlayers);
exports.default = router;
