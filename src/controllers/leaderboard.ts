import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import sql from "../config/db";
import { getDivisionInfo } from "./users";

interface LeaderboardRow {
  user_id: number;
  username: string;
  image_url: string | null;
  rank: number;
  value: number;
}

interface BoardResult {
  id: string;
  entries: {
    id: number;
    username: string;
    image_url: string | null;
    rank: number;
    value: number;
    displayValue: string;
  }[];
  me: {
    rank: number;
    value: string;
  } | null;
}

const formatNumber = (value: number) => Number(value).toLocaleString("en-US");

const buildBoard = (
  id: string,
  rows: LeaderboardRow[],
  userId: number | null,
  formatter: (value: number) => string
): BoardResult => {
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

const getTopPlayers = asyncHandler(async (req: Request, res: Response) => {
  //res.json({message:"get Leaderboard controller"});

  // select * from users where is_guest = false AND is_bot = false ORDER by rating DESC;
  const topPlayers = await sql`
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
    return {
      ...player,
      ...getDivisionInfo(player.rating),
    };
  });

  res.json(enrichedTopPlayers);
});

const getLeaderboard = asyncHandler(async (req: Request, res: Response) => {
  const leaderboard = await sql`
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
    return {
      ...player,
      ...getDivisionInfo(player.rating),
    };
  });

  res.json(enrichedLeaderboard);
});

const getAllLeaderboards = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.userId
  ? Number(req.user.userId)
  : null;

  // 1. BEST PLAYERS
  const ratingRows = await sql`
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
  const achievementRows = await sql`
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
  const streakRows = await sql`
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
  const tournamentRows = await sql`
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
  const matchesRows = await sql`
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
  const boards: BoardResult[] = [
    buildBoard("rating", ratingRows as LeaderboardRow[], userId, formatNumber),
    buildBoard(
      "achievements",
      achievementRows as LeaderboardRow[],
      userId,
      (value) => `${formatNumber(value)} XP`,
    ),
    buildBoard(
      "streak",
      streakRows as LeaderboardRow[],
      userId,
      (value) => `${formatNumber(value)} wins`,
    ),
    buildBoard(
      "tournaments",
      tournamentRows as LeaderboardRow[],
      userId,
      (value) => `${formatNumber(value)} titles`,
    ),
    buildBoard(
      "matches",
      matchesRows as LeaderboardRow[],
      userId,
      formatNumber,
    ),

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
});

export { getLeaderboard, getTopPlayers, getAllLeaderboards };
