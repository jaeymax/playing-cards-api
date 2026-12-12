import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import sql from "../config/db";

interface AuthRequest extends Request {
  user?: {
    userId: string;
  };
}


interface Division {
  name: string;
  minRating: number;
  maxRating: number;
  color?: string;
}

export const divisions: Division[] = [
  { name: "Rookie", minRating: 0, maxRating: 1199,  color: "#9CA3AF" },
  { name: "Contender", minRating: 1200, maxRating: 1399,  color: "#22C55E"},
  { name: "Strategist", minRating: 1400, maxRating: 1599, color: "#06B6D4" },
  { name: "Expert", minRating: 1600, maxRating: 1799,  color: "#3B82F6" },
  { name: "Master", minRating: 1800, maxRating: 1999, color: "#8B5CF6" },
  { name: "Grandmaster", minRating: 2000, maxRating: 2199,  color: "#F97316" },
  { name: "Legend", minRating: 2200, maxRating: 2399, color: "#EF4444" },
  { name: "Spar God", minRating: 2400, maxRating: Infinity,  color: "#FBBF24" },
];

export const getDivisionInfo = (rating: number) => {
  const currentIndex = divisions.findIndex(
    (d) => rating >= d.minRating && rating <= d.maxRating
  );

  const currentDivision = divisions[currentIndex];
  const nextDivision = divisions[currentIndex + 1] ?? null;

  return {
    rank: currentDivision.name,
    next_rank: nextDivision?.name ?? null,
    rank_color: currentDivision.color,
    current_rank_min_rating: currentDivision.minRating,
    next_rank_min_rating: nextDivision?.minRating ?? null,
    rating_to_next_rank: nextDivision
      ? nextDivision.minRating - rating
      : 0,
  };
};

const getUserProfileByUsername = asyncHandler(async (req: Request, res: Response) => {
  const { username } = req.params;

  const users = await sql`
    WITH RankedUsers AS (
      SELECT
        id,
        RANK() OVER (ORDER BY rating DESC) AS global_rank
      FROM users
      WHERE is_bot = false
        AND is_guest = false
        AND is_rated = true
    ),
    UserProfile AS (
      SELECT
        u.id,
        u.username,
        u.email,
        u.phone,
        u.country_code,
        u.is_guest,
        u.is_rated,
        u.peak_rating,
        u.max_winning_streak,
        u.podium_finishes,
        u.current_winning_streak,
        u.gold_medals,
        u.silver_medals,
        u.online_status,
        u.last_active,
        u.bronze_medals,
        u.tournaments_played,
        u.tournaments_won,
        u.notification_enabled,
        u.image_url,
        u.games_played,
        u .games_won,
        u.rating,
        u.location,
        u.created_at,
        u.updated_at,
        u.username_changed_at,
        r.global_rank
      FROM users u
      LEFT JOIN RankedUsers r ON u.id = r.id
      WHERE u.is_bot = false
    )
    SELECT id, username, email, phone, country_code, username_changed_at, is_guest, is_rated, peak_rating, max_winning_streak, notification_enabled, podium_finishes, current_winning_streak, gold_medals, silver_medals, bronze_medals, tournaments_played, tournaments_won, image_url, games_played, games_won, rating, location, created_at, updated_at, global_rank, last_active, online_status
    FROM UserProfile
    WHERE username = ${username}
  `;

  // get player rating history
  const ratingHistory = await sql`
    SELECT tournament_id, rating_before, rating_change, rating_after, tournaments.start_date, tournaments.name, (tournaments.winner_id = ${users[0].id}) AS won
    FROM ratings_history
    JOIN tournaments ON ratings_history.tournament_id = tournaments.id
    WHERE user_id = ${users[0].id}
    ORDER BY ratings_history.created_at ASC
  `;

  if (users.length === 0) {
    res.status(404);
    throw new Error("User not found");
  }

  const user = users[0];

  res.status(200).json({
    ...user,
    ...getDivisionInfo(user.rating),
    rating_history: ratingHistory,
  });
});

const getUserProfile = asyncHandler(async (req: AuthRequest, res: Response) => {
  const userId = req.user?.userId;
  console.log("Fetching profile for user ID:", userId);

  if (!userId) {
    res.status(401);
    throw new Error("Not authorized");
  }

  const users = await sql`
    WITH RankedUsers AS (
      SELECT
        id,
        RANK() OVER (ORDER BY rating DESC) AS global_rank
      FROM users
      WHERE is_bot = false
        AND is_guest = false
        AND is_rated = true
    ),
    UserProfile AS (
      SELECT
        u.id,
        u.username,
        u.email,
        u.phone,
        u.country_code,
        u.is_guest,
        u.is_rated,
        u.peak_rating,
        w.balance,
        u.max_winning_streak,
        u.podium_finishes,
        u.current_winning_streak,
        u.gold_medals,
        u.silver_medals,
        u.bronze_medals,
        u.tournaments_played,
        u.tournaments_won,
        u.notification_enabled,
        u.image_url,
        u.games_played,
        u.games_won,
        u.last_active,
        u.online_status,
        u.rating,
        u.location,
        u.created_at,
        u.updated_at,
        u.username_changed_at,
        r.global_rank
      FROM users u
      LEFT JOIN RankedUsers r ON u.id = r.id
      LEFT JOIN wallets w ON u.id = w.user_id
      WHERE u.is_bot = false
    )
    SELECT id, balance, username, email, phone, country_code, username_changed_at, is_guest, is_rated, peak_rating, max_winning_streak, notification_enabled, podium_finishes, current_winning_streak, gold_medals, silver_medals, bronze_medals, tournaments_played, tournaments_won, image_url, games_played, games_won, rating, location, created_at, updated_at, global_rank, last_active, online_status
    FROM UserProfile
    WHERE id = ${userId}
  `;

  if (users.length === 0) {
    res.status(404);
    throw new Error("User not found");
  }

  const user = users[0];

    res.status(200).json({
      ...user,
      ...getDivisionInfo(user.rating),
    });
});

// const updateUserProfile = asyncHandler(
//   async (req: AuthRequest, res: Response) => {
//     const userId = req.user?.userId;

//     if (!userId) {
//       res.status(401);
//       throw new Error("Not authorized");
//     }

//     const { phone, country } = req.body;

//     if (!phone && !country) {
//       res.status(400);
//       throw new Error(
//         "At least one field (phone or country) must be provided",
//       );
//     }

//     const user = await sql`
//       UPDATE users
//       SET 
//         phone = COALESCE(${phone}, phone),
//         country_code = COALESCE(${country}, country_code),
//         updated_at = NOW()
//       WHERE id = ${userId}
//       RETURNING id, username, email, phone, country_code, is_guest, image_url, games_played, games_won, rating, location, created_at, updated_at
//     `;

//     if (user.length === 0) {
//       res.status(404);
//       throw new Error("User not found");
//     }

//     console.log('profile updated successfully for user ID:', userId);

//     res.status(200).json(user[0]);
//   },
// );


const updateUserProfile = asyncHandler(
  async (req: AuthRequest, res: Response) => {
    const userId = req.user?.userId;

    if (!userId) {
      res.status(401);
      throw new Error("Not authorized");
    }

    const { username, phone, country } = req.body;
    console.log("Received update request for user ID:", userId, "with data:", { username, phone, country });

    if (
      username === undefined &&
      phone === undefined &&
      country === undefined
    ) {
      res.status(400);
      throw new Error("At least one field must be provided");
    }

    // Validate username if supplied
    if (username !== undefined) {
      if (typeof username !== "string") {
        res.status(400);
        throw new Error("Invalid username");
      }

      const trimmedUsername = username.trim();

      if (trimmedUsername.length < 3 || trimmedUsername.length > 16) {
        res.status(400);
        throw new Error("Username must be between 3 and 16 characters");
      }

      if (!/^[a-zA-Z0-9_]+$/.test(trimmedUsername)) {
        res.status(400);
        throw new Error(
          "Username can only contain letters, numbers and underscores"
        );
      }
    }

    // Get current user information
    const existingUser = await sql`
      SELECT id, username, username_changed_at
      FROM users
      WHERE id = ${userId}
      LIMIT 1
    `;

    if (existingUser.length === 0) {
      res.status(404);
      throw new Error("User not found");
    }

    const currentUser = existingUser[0];

    const newUsername =
      username !== undefined ? username.trim() : currentUser.username;

    const usernameChanged = newUsername !== currentUser.username;

    // Check username cooldown only when username is actually changing
    if (usernameChanged) {
      if (currentUser.username_changed_at) {
        const nextChangeDate = new Date(
          currentUser.username_changed_at
        );

        nextChangeDate.setDate(nextChangeDate.getDate() + 30);

        if (new Date() < nextChangeDate) {
          res.status(429);
          throw new Error(
            `You can change your username again on ${nextChangeDate.toLocaleDateString()}.`
          );
        }
      }

      // Check username availability
      const existingUsername = await sql`
        SELECT id
        FROM users
        WHERE LOWER(username) = LOWER(${newUsername})
        AND id != ${userId}
        LIMIT 1
      `;

      if (existingUsername.length > 0) {
        res.status(409);
        throw new Error("This username is already taken");
      }
    }

    const user = await sql`
      UPDATE users
      SET
        username = ${newUsername},
        phone = COALESCE(${phone ?? null}, phone),
        country_code = COALESCE(${country ?? null}, country_code),
        username_changed_at = CASE
          WHEN ${usernameChanged} THEN NOW()
          ELSE username_changed_at
        END,
        updated_at = NOW()
      WHERE id = ${userId}
      RETURNING
        id,
        username,
        username_changed_at,
        email,
        phone,
        country_code,
        is_guest,
        image_url,
        games_played,
        games_won,
        rating,
        location,
        created_at,
        updated_at
    `;

    console.log("Profile updated successfully for user ID:", userId);

    res.status(200).json(user[0]);
  }
);



const getUsers = asyncHandler(async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 10;
  const offset = (page - 1) * limit;

  const users = await sql`
    SELECT 
      id, 
      username, 
      image_url, 
      rating, 
      location, 
      games_played, 
      games_won, 
      created_at
    FROM users
    ORDER BY rating DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

  const totalUsers = await sql`SELECT COUNT(*) FROM users`;
  const total = totalUsers[0].count;

  res.status(200).json({
    success: true,
    users,
    pagination: {
      total,
      page,
      pages: Math.ceil(total / limit),
    },
  });
});


const checkUsernameAvailability = asyncHandler(
  async (req: AuthRequest, res: Response) => {
    const userId = req.user?.userId;

    if (!userId) {
      res.status(401);
      throw new Error("Not authorized");
    }

    const username = req.query.username;

    if (typeof username !== "string") {
      res.status(400);
      throw new Error("Username is required");
    }

    const trimmedUsername = username.trim();

    // Validate username
    if (
      trimmedUsername.length < 3 ||
      trimmedUsername.length > 16
    ) {
      res.status(400);
      throw new Error(
        "Username must be between 3 and 16 characters"
      );
    }

    if (!/^[a-zA-Z0-9_]+$/.test(trimmedUsername)) {
      res.status(400);
      throw new Error(
        "Username can only contain letters, numbers and underscores"
      );
    }

    const existingUsername = await sql`
      SELECT id
      FROM users
      WHERE LOWER(username) = LOWER(${trimmedUsername})
      AND id != ${userId}
      LIMIT 1
    `;

    res.status(200).json({
      available: existingUsername.length === 0,
    });
  }
);


export { getUserProfile, getUserProfileByUsername, updateUserProfile, getUsers, checkUsernameAvailability };
