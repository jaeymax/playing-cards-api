import type { Server } from "socket.io";
import type { Redis } from "ioredis";
import { redis } from ".";
import { Game } from "../types";
import sql from "./config/db";
import {
  createGameCardsForMatch,
  createTwoPlayerMatch,
  createTwoPlayerMatchGamePlayers,
} from "./utils/tournament";
import { connectionsKey } from "./services/presenceService";
import { ChallengerProfile } from "./services/challengeService";
import { saveGame } from "./utils/gameFunctions";
import { createNotification } from "./services/notification";

const updateWinnerWonCount = async (winnerId: number) => {
  await sql`
      UPDATE users
      SET games_won = games_won + 1
      WHERE id = ${winnerId}
   `;

  // update winning streak for winner, add 1 to current winning streak, and update max winning streak if current winning streak is greater than max winning streak
  await sql`
      UPDATE users
      SET current_winning_streak = current_winning_streak + 1,
          max_winning_streak = GREATEST(current_winning_streak + 1, max_winning_streak)
      WHERE id = ${winnerId}
   `;
};

const updateLoserWinningStreak = async (loserId: number) => {
  await sql`
      UPDATE users
      SET current_winning_streak = 0
      WHERE id = ${loserId}
   `;
};

const markGameAsEndedAndCompleted = async (gameId: number) => {
  await sql`
      UPDATE games
      SET status = 'completed', ended_at = NOW()
      WHERE id = ${gameId}
   `;
};

const markGameAsEndedAndForfeited = async (gameId: number) => {
  await sql`
      UPDATE games
      SET status = 'forfeited', ended_at = NOW()
      WHERE id = ${gameId}
   `;
  console.log("updated game with game_id", gameId, "as forfeited");
};

const markTournamentAsEndedAndCompleted = async (tournamentId: number) => {
  await sql`
      UPDATE tournaments
      SET status = 'completed', end_date = NOW()
      WHERE id = ${tournamentId}
   `;
};

// update games played for all players in a game
const updateGamesPlayedForGamePlayers = async (gameId: number) => {
  await sql`
  UPDATE users u
  SET games_played = u.games_played + 1
  FROM game_players gp
  WHERE gp.game_id = ${gameId}
    AND gp.user_id = u.id
`;
};

const getMatchWinner = (game: Game) => {
  const final_trick = game.completed_tricks[game.completed_tricks.length - 1];
  return game.players.find(
    (player) => player.position == final_trick.leader_position,
  );
};

// function go return loser of a match, but only for a  two player game
const getMatchLoser = (game: Game) => {
  if (game.players.length != 2) {
    throw new Error("getMatchLoser only works for two player games");
  }
  const winner = getMatchWinner(game);
  return game.players.find((player) => player.id != winner?.id);
};

// function to return losers of a match, for games with more than 2 players, it will return an array of losers
const getMatchLosers = (game: Game) => {
  const winner = getMatchWinner(game);
  return game.players.filter((player) => player.id != winner?.id);
};

const updateGamePlayersScores = async (game: Game) => {
  // for (const player of game.players) {
  //   await sql`
  //       UPDATE game_players
  //       SET score = ${player.score}
  //       WHERE game_id = ${game.id} AND user_id = ${player.user.id}
  //   `;
  // }

  const userIds = game.players.map((p) => p.user.id);
  const scores = game.players.map((p) => p.score);

  await sql`
    UPDATE game_players gp
    SET score = u.score
    FROM UNNEST(
      ${userIds}::int[],
      ${scores}::int[]
    ) AS u(user_id, score)
    WHERE gp.game_id = ${game.id}
      AND gp.user_id = u.user_id
  `;
};

// function to determin whether a game is a tournament game
const isTournamentMatch = async (gameId: number) => {
  // join on tournaments table and return the format of the tournament
  const result = await sql`
      SELECT tm.tournament_id, tr.round_number, t.format
           FROM tournament_matches tm
           JOIN tournament_rounds tr ON tm.round_id = tr.id
           JOIN tournaments t ON tm.tournament_id = t.id
        WHERE tm.game_id = ${gameId}
    `;

  return result.length > 0
    ? {
        id: result[0].tournament_id,
        current_round_number: result[0].round_number,
        format: result[0].format,
      }
    : null;
};

const getGamesByCodes = async (codes: string[]) => {
  try {
    const keys = codes.map((code) => `${code}`);
    const games = await redis.mget(keys);
    return games.map((g) => g && JSON.parse(g)).filter(Boolean);
  } catch (err) {
    console.log("Error getting games from redis", err);
    return null;
  }
};

const createMatchmakerMatch = async (user1: number, user2: number) => {
  const game = await createTwoPlayerMatch(user1, "in_progress");

  const { gameplayer1, gameplayer2 } = await createTwoPlayerMatchGamePlayers(
    game.id,
    user1,
    user2,
  );

  const gameCards = await createGameCardsForMatch(game.id, gameplayer1.id);

  const newGame = {
    ...game,
    players: [gameplayer1, gameplayer2],
    cards: gameCards,
  };
  return newGame;
};

const createChallengeGame = async (
  user1Id: number,
  user2Id: number,
): Promise<any> => {
  const game = await createTwoPlayerMatch(user1Id, "in_progress");

  const { gameplayer1, gameplayer2 } = await createTwoPlayerMatchGamePlayers(
    game.id,
    user1Id,
    user2Id,
  );

  const gameCards = await createGameCardsForMatch(game.id, gameplayer1.id);

  const newGame = {
    ...game,
    players: [gameplayer1, gameplayer2],
    cards: gameCards,
  };

  await saveGame(game.code, newGame);

  return game.code; // Return the game code instead of the entire game object
};

const createEmitToUser = (serverSocket: Server, redis: Redis) => {
  return async (
    userId: number,
    event: string,
    payload: unknown,
  ): Promise<void> => {
    const userIdString = String(userId);
    const key = connectionsKey(userIdString);
    const now = Date.now();

    // Remove expired socket connections.
    await redis.zremrangebyscore(key, "-inf", now);

    // Retrieve all active socket IDs for this user.
    const socketIds = await redis.zrange(key, 0, -1);

    if (socketIds.length === 0) {
      return;
    }

    // Emit to every active device/tab belonging to this user.
    const emissions = socketIds.map((socketId) =>
      serverSocket.to(socketId).emit(event, payload),
    );

    // Socket.IO emit() is synchronous; it doesn't confirm delivery.
    void emissions;
  };
};

const getPlayerProfile = async (
  userId: number,
): Promise<ChallengerProfile | null> => {
  const result = await sql`
    SELECT id, username, image_url, rating, games_played, games_won, current_winning_streak, max_winning_streak
    FROM users
    WHERE id = ${userId}
  `;

  if (result.length === 0) {
    throw new Error(`User with ID ${userId} not found`);
  }

  return result[0] as ChallengerProfile;
};

const updateRivalH2H = async (winnerId: number, loserId: number) => {
  try {
    if (winnerId === loserId) {
      throw new Error("Winner and loser cannot be the same player");
    }

    const player1Id = Math.min(winnerId, loserId);
    const player2Id = Math.max(winnerId, loserId);

    const player1Won = winnerId === player1Id;

    await sql`
      INSERT INTO rivals (
        player_1_id,
        player_2_id,
        player_1_wins,
        player_2_wins,
        total_matches,
        last_match_at
      )
      VALUES (
        ${player1Id},
        ${player2Id},
        ${player1Won ? 1 : 0},
        ${player1Won ? 0 : 1},
        1,
        NOW()
      )
      ON CONFLICT (player_1_id, player_2_id)
      DO UPDATE SET
        player_1_wins = rivals.player_1_wins +
          ${player1Won ? 1 : 0},

        player_2_wins = rivals.player_2_wins +
          ${player1Won ? 0 : 1},

        total_matches = rivals.total_matches + 1,

        last_match_at = NOW(),
        updated_at = NOW();
    `;

    return true;
  } catch (error) {
    console.error("Error updating Rival H2H:", error);
    throw error;
  }
};

const checkForEndOfHandAchievements = async (
  game: Game,
  winner_id: number,
  winning_card_rank: string,
  points: number,
) => {
  if (points === 4) {
    const achievement = await getAchievementByCode("DOUBLE_SEVEN");
    const result = await createUserAchievement(winner_id, achievement.id);
    if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
    }
  }

  if (points === 5) {
    const achievement = await getAchievementByCode("SEVEN_AND_SIX");
    const result = await createUserAchievement(winner_id, achievement.id);
    console.log("SEVEN_AND_SIX achievement result:", result);
    if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
    }
  }

  if (points === 6) {
    if (winning_card_rank === "6") {
      // Handle the achievement for winning with a double 6
      const achievement = await getAchievementByCode("DOUBLE_SIX");
      const result = await createUserAchievement(winner_id, achievement.id);
      if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
      }
    }
    if (winning_card_rank === "7") {
      // Handle the achievement for winning with a triple 7
      const achievement = await getAchievementByCode("TRIPLE_SEVEN");
      const result = await createUserAchievement(winner_id, achievement.id);
      if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
      }
    }
  }

  if (points === 7) {
    // Handle the achievement for scoring 7 points in a hand
    const achievement = await getAchievementByCode("SEVEN_POINT_COMBO");
    const result = await createUserAchievement(winner_id, achievement.id);
    if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
    }
  }

  if (points === 8) {
    // Handle the achievement for scoring 8 points in a hand
    const achievement = await getAchievementByCode("EIGHT_POINT_COMBO");
    const result = await createUserAchievement(winner_id, achievement.id);
    if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
    }
  }

  if (points === 9) {
    // Handle the achievement for scoring 9 points in a hand
    const achievement = await getAchievementByCode("TRIPLE_SIX");
    const result = await createUserAchievement(winner_id, achievement.id);
    if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
    }
  }
};

const checkForEndOfMatchAchievements = async (
  game: Game,
  winner_id: number,
  winner_score: number,
  win_points: number,
) => {
  if (winner_score === win_points) {
    // Handle the achievement for winning with a perfect score
    const achievement = await getAchievementByCode("PERFECT_FINISH");
    const result = await createUserAchievement(winner_id, achievement.id);
    if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
    }
  }

  if (game.player_count === 2) {
    const loser = getMatchLoser(game);
    const winner = getMatchWinner(game);
    if (loser && loser.score === 0) {
      // Handle the achievement for winning against a player who scored 0 points
      const achievement = await getAchievementByCode("CLEAN_SHEET");
      const result = await createUserAchievement(
        winner_id,
        achievement.id,
      );

       if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
    }

      const achievement5 = await getAchievementByCode("FLAWLESS_VICTORY");
      const resultachievment5 = await createUserAchievement(winner_id, achievement5.id);

      if(resultachievment5.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement5.name}`, 'achievement');
      }


      // Handle the achievement for winning 10 clean sheets
      const achievement25 = await getAchievementByCode("UNTOUCHABLE");

      
      const resultachievement25 = await createUserAchievement(winner_id, achievement25.id);

      if(resultachievement25.isNewlyCompleted) {

        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement25.name}`, 'achievement');
      }
    }
    if ((winner && loser) && (winner?.score - loser?.score) > 10) {
      // Handle the achievement for winning with a score difference of more than 10 points
      const achievement = await getAchievementByCode("NO_MERCY");
      const result = await createUserAchievement(winner_id, achievement.id);
      if(result.isNewlyCompleted) {
        // create a notification for the user about the achievement
        await createNotification(winner_id, 'achievement', 'Achievement Unlocked', `Congratulations! You unlocked ${achievement.name}`, 'achievement');
      }
    }
  }
};

const getAchievementByCode = async (achievementCode: string) => {
  try {
    const result = await sql`
      SELECT *
      FROM achievements
      WHERE code = ${achievementCode}
    `;

    if (result.length === 0) {
      throw new Error(`Achievement with code ${achievementCode} not found`);
    }

    console.log("Fetched achievement by code:", result[0]);
    return result[0];
  } catch (error) {
    console.error("Error fetching achievement by code:", error);
    throw error;
  }
};

type AchievementResult = {
  status: "created" | "progress_updated" | "completed" | "already_completed";
  achievement: any;
  isNewlyCompleted: boolean;
};

const createUserAchievement = async (
  userId: number,
  achievementId: number
): Promise<AchievementResult> => {
  try {
    const [achievement] = await sql`
      SELECT *
      FROM achievements
      WHERE id = ${achievementId}
    `;

    if (!achievement) {
      throw new Error(`Achievement with id ${achievementId} not found`);
    }

    const existingAchievement = await sql`
      SELECT *
      FROM user_achievements
      WHERE user_id = ${userId}
        AND achievement_id = ${achievementId}
    `;

    const existing = existingAchievement[0];

    // Determine the required target.
    const target = Number(achievement.target_value);

    // Existing achievement record
    if (existing) {
      // Already unlocked: do not increment again.
      if (existing.unlocked_at) {
        return {
          status: "already_completed",
          achievement: existing,
          isNewlyCompleted: false,
        };
      }

      const updatedValue = Number(existing.current_value) + 1;

      const isCompleted = target > 0 && updatedValue >= target;

      const [updatedAchievement] = await sql`
        UPDATE user_achievements
        SET
          current_value = ${updatedValue},
          unlocked_at = ${
            isCompleted ? new Date().toISOString() : null
          }
        WHERE user_id = ${userId}
          AND achievement_id = ${achievementId}
        RETURNING *
      `;

      return {
        status: isCompleted ? "completed" : "progress_updated",
        achievement: updatedAchievement,
        isNewlyCompleted: isCompleted,
      };
    }

    // First progress record
    const initialValue = 1;
    const isCompleted = target > 0 && initialValue >= target;

    const [newAchievement] = await sql`
      INSERT INTO user_achievements (
        user_id,
        achievement_id,
        current_value,
        unlocked_at
      )
      VALUES (
        ${userId},
        ${achievementId},
        ${initialValue},
        ${isCompleted ? new Date().toISOString() : null}
      )
      RETURNING *
    `;

    return {
      status: isCompleted ? "completed" : "created",
      achievement: newAchievement,
      isNewlyCompleted: isCompleted,
    };

  } catch (error) {
    console.error("Error creating user achievement:", error);
    throw error;
  }
};


// const createUserAchievement = async (userId: number, achievementId: number) => {
//   try {
//     // Check if the user already has this achievement and increment the current_value

//     // get the achievement from the achievements table by id
//     const achievement = await sql`
//       SELECT *
//       FROM achievements
//       WHERE id = ${achievementId}
//     `;

//     if (achievement.length === 0) {
//       throw new Error(`Achievement with id ${achievementId} not found`);
//     }

//     const achievementData = achievement[0];

//     const existingAchievement = await sql`
//       SELECT *
//       FROM user_achievements
//       WHERE user_id = ${userId} AND achievement_id = ${achievementId}
//     `;

//     if (existingAchievement.length > 0) {
//       // User already has this achievement, increment the current_value
//       const existingAchievementData = existingAchievement[0];
//       if (
//         existingAchievementData.current_value < achievementData.target_value
//       ) {
//         const updatedAchievement = await sql`
//           UPDATE user_achievements
//           SET current_value = current_value + 1
//           WHERE user_id = ${userId} AND achievement_id = ${achievementId}
//           RETURNING *
//         `;
//         return updatedAchievement[0];
//       } else {
//         // User has already reached the max value for this achievement, do not increment
//         return existingAchievementData;
//       }
//     }
//     const result = await sql`
//       INSERT INTO user_achievements (user_id, achievement_id, current_value)
//       VALUES (${userId}, ${achievementId}, 1)
//       RETURNING *
//     `;
//     return result[0];
//   } catch (error) {
//     console.error("Error creating user achievement:", error);
//     throw error;
//   }
// };

export {
  updateWinnerWonCount,
  updateLoserWinningStreak,
  markGameAsEndedAndCompleted,
  markGameAsEndedAndForfeited,
  updateGamesPlayedForGamePlayers,
  getMatchWinner,
  updateGamePlayersScores,
  isTournamentMatch,
  getMatchLoser,
  markTournamentAsEndedAndCompleted,
  getGamesByCodes,
  createMatchmakerMatch,
  createEmitToUser,
  getPlayerProfile,
  createChallengeGame,
  updateRivalH2H,
  checkForEndOfHandAchievements,
  createUserAchievement,
  getAchievementByCode,
  checkForEndOfMatchAchievements,
};
