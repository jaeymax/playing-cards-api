"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAllLeaderboards = exports.getTopPlayers = exports.getLeaderboard = void 0;
const express_async_handler_1 = __importDefault(require("express-async-handler"));
const db_1 = __importDefault(require("../config/db"));
const users_1 = require("./users");
const formatNumber = (value) => Number(value).toLocaleString("en-US");
const buildBoard = (id, rows, userId, formatter) => {
    const entries = rows
        .filter((row) => Number(row.rank) <= 10)
        .map((row) => ({
        id: Number(row.user_id),
        username: row.username,
        image_url: row.image_url,
        rank: Number(row.rank),
        value: Number(row.value),
        displayValue: formatter(Number(row.value)),
    }));
    const myRow = userId !== null
        ? rows.find((row) => Number(row.user_id) === userId)
        : undefined;
    return {
        id,
        entries,
        me: myRow
            ? {
                rank: Number(myRow.rank),
                value: formatter(Number(myRow.value)),
            }
            : null,
    };
};
const getTopPlayers = (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    //res.json({message:"get Leaderboard controller"});
    // select * from users where is_guest = false AND is_bot = false ORDER by rating DESC;
    const topPlayers = yield (0, db_1.default) `
          SELECT username, image_url, rating,
          RANK() OVER (ORDER BY rating DESC) as global_rank
          FROM users 
          WHERE is_guest = false 
          AND is_bot = false 
          AND is_rated = true
          AND last_tournament_at >= NOW() - INTERVAL '30 days'
          ORDER BY rating DESC
          LIMIT 5
      `;
    const enrichedTopPlayers = topPlayers.map((player) => {
        return Object.assign(Object.assign({}, player), (0, users_1.getDivisionInfo)(player.rating));
    });
    res.json(enrichedTopPlayers);
}));
exports.getTopPlayers = getTopPlayers;
const getLeaderboard = (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const leaderboard = yield (0, db_1.default) `
        SELECT 
            username, 
            image_url, 
            rating,
            CASE
                WHEN games_played = 0 THEN 0
                ELSE ROUND((games_won::decimal / games_played) * 100, 2)
            END as win_rate,
            RANK() OVER (ORDER BY rating DESC) as global_rank
        FROM users 
        WHERE is_guest = false 
        AND is_bot = false 
        AND is_rated = true
        AND last_tournament_at >= NOW() - INTERVAL '30 days'
        ORDER BY rating DESC
    `;
    // enrich the leaderboard data with player_rank and rank_color data
    const enrichedLeaderboard = leaderboard.map((player) => {
        return Object.assign(Object.assign({}, player), (0, users_1.getDivisionInfo)(player.rating));
    });
    res.json(enrichedLeaderboard);
}));
exports.getLeaderboard = getLeaderboard;
const getAllLeaderboards = (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const userId = ((_a = req.user) === null || _a === void 0 ? void 0 : _a.userId)
        ? Number(req.user.userId)
        : null;
    // 1. BEST PLAYERS
    const ratingRows = yield (0, db_1.default) `
        WITH ranked_players AS (
          SELECT
            u.id AS user_id,
            u.username,
            u.image_url,
            u.rating AS value,
            RANK() OVER (
              ORDER BY u.rating DESC
            )::int AS rank
          FROM users u
          WHERE
            COALESCE(u.is_guest, false) = false
            AND COALESCE(u.is_bot, false) = false
            AND u.is_rated = true
            AND last_tournament_at >= NOW() - INTERVAL '30 days'
        )
        SELECT *
        FROM ranked_players
        WHERE rank <= 10 OR user_id = ${userId}
        ORDER BY rank ASC
      `;
    // 2. ACHIEVEMENT KINGS
    // Points are calculated from unlocked achievements.
    const achievementRows = yield (0, db_1.default) `
        WITH achievement_scores AS (
          SELECT
            ua.user_id,
            SUM(a.points)::int AS total_points
          FROM user_achievements ua
          INNER JOIN achievements a
            ON a.id = ua.achievement_id
          WHERE ua.unlocked_at IS NOT NULL
          GROUP BY ua.user_id
        ),
        ranked_players AS (
          SELECT
            u.id AS user_id,
            u.username,
            u.image_url,
            COALESCE(s.total_points, 0)::int AS value,
            RANK() OVER (
              ORDER BY COALESCE(s.total_points, 0) DESC
            )::int AS rank
          FROM users u
          INNER JOIN achievement_scores s
            ON s.user_id = u.id
          WHERE
            COALESCE(u.is_guest, false) = false
            AND COALESCE(u.is_bot, false) = false
            AND s.total_points > 0
        )
        SELECT *
        FROM ranked_players
        WHERE rank <= 10 OR user_id = ${userId}
        ORDER BY rank ASC
      `;
    // 3. CURRENT STREAK
    const streakRows = yield (0, db_1.default) `
        WITH ranked_players AS (
          SELECT
            u.id AS user_id,
            u.username,
            u.image_url,
            u.current_winning_streak AS value,
            RANK() OVER (
              ORDER BY u.current_winning_streak DESC
            )::int AS rank
          FROM users u
          WHERE
            COALESCE(u.is_guest, false) = false
            AND COALESCE(u.is_bot, false) = false
            AND u.current_winning_streak > 0
        )
        SELECT *
        FROM ranked_players
        WHERE rank <= 10 OR user_id = ${userId}
        ORDER BY rank ASC
      `;
    // 4. TOURNAMENT CHAMPIONS
    const tournamentRows = yield (0, db_1.default) `
  WITH ranked_players AS (
    SELECT
      u.id AS user_id,
      u.username,
      u.image_url,
      u.tournaments_won AS value,
      RANK() OVER (
        ORDER BY u.tournaments_won DESC
      )::int AS rank
    FROM users u
    WHERE
      COALESCE(u.is_guest, false) = false
      AND COALESCE(u.is_bot, false) = false
      AND u.tournaments_won > 0
  )
  SELECT *
  FROM ranked_players
  WHERE rank <= 10 OR user_id = ${userId}
  ORDER BY rank ASC
`;
    // 5. MOST COMPETITIVE
    const matchesRows = yield (0, db_1.default) `
        WITH ranked_players AS (
          SELECT
            u.id AS user_id,
            u.username,
            u.image_url,
            u.games_played AS value,
            RANK() OVER (
              ORDER BY u.games_played DESC
            )::int AS rank
          FROM users u
          WHERE
            COALESCE(u.is_guest, false) = false
            AND COALESCE(u.is_bot, false) = false
            AND u.games_played > 0
        )
        SELECT *
        FROM ranked_players
        WHERE rank <= 10 OR user_id = ${userId}
        ORDER BY rank ASC
      `;
    // Build the response.
    const boards = [
        buildBoard("rating", ratingRows, userId, formatNumber),
        buildBoard("achievements", achievementRows, userId, (value) => `${formatNumber(value)} XP`),
        buildBoard("streak", streakRows, userId, (value) => `${formatNumber(value)} wins`),
        buildBoard("tournaments", tournamentRows, userId, (value) => `${formatNumber(value)} titles`),
        buildBoard("matches", matchesRows, userId, formatNumber),
        // Future boards
        {
            id: "climb",
            entries: [],
            me: null,
        },
        {
            id: "rising",
            entries: [],
            me: null,
        },
        {
            id: "giants",
            entries: [],
            me: null,
        },
    ];
    res.status(200).json({ boards });
}));
exports.getAllLeaderboards = getAllLeaderboards;
