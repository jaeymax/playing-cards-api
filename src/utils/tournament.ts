import { assert } from "console";
import { matchForfeiter} from "..";
import sql from "../config/db"; // Ensure sql is properly typed in the db configuration file
import {
  fisherYatesShuffle,
  getSingleEliminationTournamentLobbyData,
  saveGame,
} from "./gameFunctions";
import {
  getGamesByCodes,
  markTournamentAsEndedAndCompleted,
} from "../utils";
import { create } from "axios";
import { createNotification, sendNotificationToUser, sendPushNotification } from "../services/notification";

const createNextSwissRoundMatches = async (
  roundNumber: number,
  tournamentId: number,
) => {
  // Implementation for creating the next round in a swiss tournament
  try {
    const round = await createSwissRound(tournamentId, roundNumber);

    let participants =
      await getSwissTournamentParticipantsByScore(tournamentId);

    let byePlayer = null;

    if (participants.length % 2 != 0) {
      // grant the lowest player who hasn't received a bye yet a bye
      for (let i = participants.length - 1; i >= 0; i--) {
        if (!participants[i].has_received_bye) {
          byePlayer = participants[i];
          break;
        }
      }

      if (!byePlayer) {
        byePlayer = participants[participants.length - 1];
      }
    }

    if (byePlayer) {
      participants = participants.filter((p) => p.id !== byePlayer.id);
      const game = await createByeMatch(byePlayer.id);

      const gameplayer = await createMatchGamePlayer(
        game.id,
        byePlayer.id,
        0,
        true,
      );

      await createSingleEliminationByeMatch(
        tournamentId,
        game.id,
        round.id,
        byePlayer.id,
        Math.floor(participants.length / 2) + 1,
      );
      console.log(`created match for only ${byePlayer.username}`);

      await sql`
              UPDATE tournament_participants
              SET score = score + 1
              WHERE tournament_id = ${tournamentId} AND user_id = ${byePlayer.id}
            `;

      const newGame = {
        ...game,
        players: [gameplayer],
        cards: null,
      };

      await saveGame(game.code, newGame);
      console.log("game saved to memory", game.code);
    }

    console.log("bye player", byePlayer);

    participants = await pairSwissRoundParticipants(participants, tournamentId);

    console.log("swiss participants by score", participants);
    const lastRoundNumber = Math.ceil(Math.log2(participants.length));
    const isLastRound = roundNumber >= lastRoundNumber;

    for (let i = 0; i < participants.length; i += 2) {
      const player1 = participants[i];
      const player2 = participants[i + 1];

      if (!player2) {
        // Handle odd number of players - auto-advance
        const game = await createByeMatch(player1.id);

        const gameplayer = await createMatchGamePlayer(
          game.id,
          player1.id,
          0,
          true,
        );

        await createSingleEliminationByeMatch(
          tournamentId,
          game.id,
          round.id,
          player1.id,
          Math.floor(i / 2) + 1,
        );
        console.log(`created match for only ${player1.username}`);

        const newGame = {
          ...game,
          players: [gameplayer],
          cards: null,
        };
        await sql`
          UPDATE tournament_participants
          SET score = score + 1
          WHERE tournament_id = ${tournamentId}
          AND user_id = ${player1.id}
        `;
        await saveGame(game.code, newGame);
        console.log("game saved to memory", game.code);
        break;
      }

      const game = await createTwoPlayerMatch(
        player1.id,
        "waiting",
        isLastRound,
        true,
      );

      const { gameplayer1, gameplayer2 } =
        await createTwoPlayerMatchGamePlayers(game.id, player1.id, player2.id);

      const gameCards = await createGameCardsForMatch(game.id, gameplayer1.id);

      // Create match
      await createSwissMatch(
        tournamentId,
        game.id,
        round.id,
        player1.id,
        player2.id,
        "in_progress",
        Math.floor(i / 2) + 1,
      );

      // update tournaments current round number
      await sql`
          UPDATE tournaments
          SET current_round_number = ${roundNumber}
          WHERE id = ${tournamentId}
        `;

      game.turn_started_at = Date.now();
      game.turn_ends_at =
        game.turn_started_at + (game.turn_timeout_seconds + 0) * 1000;

      await matchForfeiter.scheduleForfeit(
        game.code,
        (game.turn_timeout_seconds + 0) * 1000,
      );

      // Prepare and save game to Redis
      const newGame = {
        ...game,
        players: [gameplayer1, gameplayer2],
        cards: gameCards,
      };

      await saveGame(game.code, newGame);
      console.log("game saved to memory successfully", game.code);

      const link = `https://sparplay.com/tournaments/${tournamentId}`;


        let title = `${player1.username}! Your Match is Ready`;
        let body = `You vs ${player2.username}`;
        await sendNotificationToUser(player1.id, title, body, link);
        //sendPushNotification(player1.push_token, title, body, link);
      

      
        title = `${player2.username}! Your Match is Ready`;
        body = `You vs ${player1.username}`;
        await sendNotificationToUser(player2.id, title, body, link);
      
    }
  } catch (error) {
    console.error("Error advancing to next round:", error);
    throw error;
  }
};

// flag
const createSwissRound = async (tournamentId: number, roundNumber: number) => {
  const round = await sql`
      INSERT INTO tournament_rounds (tournament_id, round_number)
      VALUES (${tournamentId}, ${roundNumber}) ON CONFLICT (tournament_id, round_number) DO NOTHING
      RETURNING id
    `;
  return round[0];
};

//flag
const createSwissMatch = async (
  tournamentId: number,
  matchId: number,
  roundId: number,
  player1Id: number,
  player2Id: number,
  status: string,
  matchOrder: number,
) => {
  const match = await sql`
          INSERT INTO tournament_matches (
            tournament_id,
            game_id,
            round_id,
            player1_id,
            player2_id,
            status,
            match_order
          ) VALUES (
            ${tournamentId},
            ${matchId},
            ${roundId},
            ${player1Id},
            ${player2Id},
            ${status},
            ${matchOrder}
          )
          RETURNING id, status
        `;
  return match[0];
};

const createNextSingleEliminationRoundMatches = async (
  roundNumber: number,
  tournamentId: number,
) => {
  // Implementation for creating the next round in a single elimination tournament

  try {
    const round = await createSingleEliminationRound(tournamentId, roundNumber);

    let participants = await getSingleEliminationTournamentParticipantsByStatus(
      tournamentId,
      "qualified",
    );
    const is_final_match = participants.length == 2;

    let byePlayer = null;

    if (participants.length % 2 != 0) {
      // grant the lowest player who hasn't received a bye yet a bye
      for (let i = participants.length - 1; i >= 0; i--) {
        if (!participants[i].has_received_bye) {
          byePlayer = participants[i];
          break;
        }
      }

      if (!byePlayer) {
        byePlayer = participants[participants.length - 1];
      }
    }

    if (byePlayer) {
      participants = participants.filter((p) => p.id !== byePlayer.id);
      const game = await createByeMatch(byePlayer.id);

      const gameplayer = await createMatchGamePlayer(
        game.id,
        byePlayer.id,
        0,
        true,
      );

      await createSingleEliminationByeMatch(
        tournamentId,
        game.id,
        round.id,
        byePlayer.id,
        Math.floor(participants.length / 2) + 1,
      );
      console.log(`created match for only ${byePlayer.username}`);

      const newGame = {
        ...game,
        players: [gameplayer],
        cards: null,
      };

      await saveGame(game.code, newGame);
      console.log("game saved to memory", game.code);
    }

    console.log("bye player", byePlayer);

    fisherYatesShuffle(participants);

    // Pair players and create matches
    for (let i = 0; i < participants.length; i += 2) {
      const player1 = participants[i];
      const player2 = participants[i + 1];

      const game = await createTwoPlayerMatch(
        player1.id,
        "waiting",
        is_final_match,
        true,
      );

      const { gameplayer1, gameplayer2 } =
        await createTwoPlayerMatchGamePlayers(game.id, player1.id, player2.id);

      const gameCards = await createGameCardsForMatch(game.id, gameplayer1.id);
      // Create match
      await createSingleEliminationMatch(
        tournamentId,
        game.id,
        round.id,
        player1.id,
        player2.id,
        "in_progress",
        Math.floor(i / 2) + 1,
      );

      // update tournaments current round number
      await sql`
        UPDATE tournaments
        SET current_round_number = ${roundNumber}
        WHERE id = ${tournamentId}
      `;

      game.turn_started_at = Date.now();
      game.turn_ends_at =
        game.turn_started_at + (game.turn_timeout_seconds + 0) * 1000;

      await matchForfeiter.scheduleForfeit(
        game.code,
        (game.turn_timeout_seconds + 0) * 1000,
      );

      // Prepare and save game to Redis
      const newGame = {
        ...game,
        players: [gameplayer1, gameplayer2],
        cards: gameCards,
      };

      await saveGame(game.code, newGame);
      console.log("game saved to memory successfully", game.code);

      const link = `https://sparplay.com/tournaments/${tournamentId}`;

      // send push notification to players
    
      let title = `${player1.username}! Your Match is Ready`;
      let body = `You vs ${player2.username}`;
      sendNotificationToUser(player1.id, title, body, link);
      

      
      title = `${player2.username}! Your Match is Ready`;
      body = `You vs ${player1.username}`;
      sendNotificationToUser(player2.id, title, body, link);
      

      // const lobbyData = await getSingleEliminationTournamentLobbyData(tournamentId);

      // serverSocket
      //   .to(`tournament_${tournamentId}`)
      //   .emit("lobbyUpdate", lobbyData);
    }
  } catch (error) {
    console.error("Error advancing to next round:", error);
    throw error;
  }
};

const getSwissTournamentParticipantsByScore = async (tournamentId: number) => {
  const participants = await sql`
    SELECT u.id, u.username, u.is_rated, u.push_token, u.image_url, tp.score, tp.has_received_bye
    FROM users u
    JOIN tournament_participants tp ON u.id = tp.user_id
    WHERE tp.tournament_id = ${tournamentId}
    ORDER BY tp.score DESC, u.rating DESC
  `;
  return participants;
};

const getSingleEliminationTournamentParticipants = async (
  tournamentId: number,
) => {
  const participants = await sql`
    SELECT u.id, u.username, u.push_token, u.rating, u.is_rated, u.image_url, tp.status, tp.has_received_bye, tp.score, tp.losses
    FROM users u
    JOIN tournament_participants tp ON u.id = tp.user_id
    WHERE tp.tournament_id = ${tournamentId}
    ORDER BY u.rating DESC
  `;
  return participants;
};

const getSingleEliminationTournamentParticipantsByStatus = async (
  tournamentId: number,
  status: string,
) => {
  const participants = await sql`
    SELECT u.id, tp.user_id, tp.has_received_bye, u.username, u.image_url, u.push_token, tp.status, tp.score, tp.losses
    FROM users u
    JOIN tournament_participants tp ON u.id = tp.user_id
    WHERE tp.tournament_id = ${tournamentId} AND status = ${status}
    ORDER BY u.username
  `;
  return participants;
};

const createSingleEliminationRound = async (
  tournamentId: number,
  roundNumber: number,
) => {
  const round = await sql`
      INSERT INTO tournament_rounds (tournament_id, round_number)
      VALUES (${tournamentId}, ${roundNumber}) ON CONFLICT (tournament_id, round_number) DO NOTHING
      RETURNING id
    `;
  return round[0];
};

const createSingleEliminationByeMatch = async (
  tournamentId: number,
  matchId: number,
  roundId: number,
  playerId: number,
  matchOrder: number,
) => {
  const match = await sql`
          INSERT INTO tournament_matches (
            tournament_id,
            game_id,
            round_id,
            player1_id,
            player2_id,
            status,
            winner_id,
            match_order
          ) VALUES (
            ${tournamentId},
            ${matchId},
            ${roundId},
            ${playerId},
            NULL,
            'completed',
            ${playerId},
            ${matchOrder}
          )
          RETURNING id, status
        `;

  await sql`UPDATE tournament_participants SET has_received_bye = TRUE where user_id = ${playerId} AND tournament_id = ${tournamentId}`;
  return match[0];
};

const createSingleEliminationMatch = async (
  tournamentId: number,
  matchId: number,
  roundId: number,
  player1Id: number,
  player2Id: number,
  status: string,
  matchOrder: number,
) => {
  const match = await sql`
          INSERT INTO tournament_matches (
            tournament_id,
            game_id,
            round_id,
            player1_id,
            player2_id,
            status,
            match_order
          ) VALUES (
            ${tournamentId},
            ${matchId},
            ${roundId},
            ${player1Id},
            ${player2Id},
            ${status},
            ${matchOrder}
          )
          RETURNING id, status
        `;
  return match[0];
};

const createTwoPlayerMatch = async (
  player1Id: number,
  status: string = 'waiting',
  isFinalRound: boolean = false,
  is_rated: boolean = false,
) => {
  const match = await sql`
      INSERT INTO games (
        code,
        created_by,
        player_count,
        status,
        current_turn_user_id,
        is_rated,
        is_final_match
      ) VALUES (
        ${Math.random().toString(36).substring(2, 12)},
        ${player1Id},
        2,
        ${status},
        ${player1Id},
        ${is_rated},
        ${isFinalRound}
      )
      RETURNING *
    `;
  return match[0];
};

const createByeMatch = async (playerId: number) => {
  const match = await sql`
          INSERT INTO games (
            code,
            created_by,
            player_count,
            status,
            current_turn_user_id,
            is_rated
          ) VALUES (
            ${Math.random().toString(36).substring(2, 12)},
            ${playerId},
            2,
            'completed',
            ${playerId},
            true
          )
          RETURNING *
        `;
  return match[0];
};

const createTwoPlayerMatchGamePlayers = async (
  matchId: number,
  player1Id: number,
  player2Id: number,
) => {
  const gameplayers = await sql.transaction((sql) => [
    sql`
          INSERT INTO game_players (game_id, user_id, position, is_dealer, status)
          VALUES (
            ${matchId},
            ${player1Id},
            0,
            true,
            'active'
          )
          RETURNING
            id,
            game_id,
            score,
            games_won,
            position,
            is_dealer,
            status,
            (SELECT json_build_object(
              'id', id,
              'username', username,
              'image_url', image_url,
              'rating', rating
            ) FROM users WHERE id = user_id) as user
        `,
    sql`
          INSERT INTO game_players (game_id, user_id, position, is_dealer, status)
          VALUES (
            ${matchId},
            ${player2Id},
            1,
            false,
            'active'
          )
          RETURNING
            id,
            game_id,
            score,
            games_won,
            position,
            is_dealer,
            status,
            (SELECT json_build_object(
              'id', id,
              'username', username,
              'image_url', image_url,
              'rating', rating
            ) FROM users WHERE id = user_id) as user
        `,
  ]);

  return {
    gameplayer1: gameplayers[0][0],
    gameplayer2: gameplayers[1][0],
  };
};

const createGameCardsForMatch = async (
  matchId: number,
  player1GamePlayerId: number,
) => {
  const cards = await sql`SELECT card_id FROM cards ORDER BY RANDOM()`;
  const gameCards = await sql`
      INSERT INTO game_cards (game_id, card_id, player_id, hand_position, status)
      SELECT
        ${matchId},
        unnest(${cards.map((c) => c.card_id)}::integer[]),
        ${player1GamePlayerId},
        -1,
        'in_deck'
      RETURNING
          id,
          game_id,
          player_id,
          status,
          hand_position,
          trick_number,
          pos_x,
          pos_y,
          rotation,
          z_index,
          animation_state,
          (SELECT json_build_object(
           'card_id', card_id,
            'suit', suit,
            'value', value,
            'rank', rank,
            'image_url', image_url
          ) FROM cards WHERE card_id = game_cards.card_id) as card
    `;

  return gameCards;
};

const createMatchGamePlayer = async (
  matchId: number,
  playerId: number,
  player_position: number,
  is_dealer: boolean,
) => {
  const gameplayer = await sql`
          INSERT INTO game_players (game_id, user_id, position, is_dealer, status)
          VALUES (
            ${matchId},
            ${playerId},
            ${player_position},
            ${is_dealer},
            'active'
          )
          RETURNING
            id,
            game_id,
            score,
            games_won,
            position,
            is_dealer,
            status,
            (SELECT json_build_object(
              'id', id,
              'username', username,
              'image_url', image_url,
              'rating', rating
            ) FROM users WHERE id = user_id) as user
        `;

  return { gameplayer: gameplayer[0] };
};

// function to update singleElimination match Results like match status and eliminated players
const updateSingleEliminationMatchResults = async (
  matchId: number,
  winnerId: number,
  loserId: number,
  tournamentId: number,
) => {
  await sql`
  UPDATE tournament_matches
  SET winner_id = ${winnerId}, status = 'completed'
  WHERE game_id = ${matchId}
`;

  await sql`
UPDATE tournament_participants
SET status = 'eliminated'
WHERE tournament_id = ${tournamentId}
AND user_id = ${loserId}
`;
};

const updateSwissMatchResults = async (
  matchId: number,
  winnerId: number,
  loserId: number,
  tournamentId: number,
) => {
  await sql`
  UPDATE tournament_matches
  SET winner_id = ${winnerId}, status = 'completed'
  WHERE game_id = ${matchId}
`;

  // Update the winners score by 1
  await sql`
     UPDATE tournament_participants
     SET score = score + 1
     WHERE tournament_id = ${tournamentId}
     AND user_id = ${winnerId}
 `;

  // update the losers score by 1
  await sql`
      UPDATE tournament_participants
      SET losses = losses + 1
      WHERE tournament_id = ${tournamentId}
      AND user_id = ${loserId}
      `;
};

const calculateBuchholzScoresForSwissRound = async (
  tournamentId: number,
  participants: any[],
) => {
  for (let participant of participants) {
    const buchholzResult = await sql`
      SELECT COALESCE(SUM(op_tp.score), 0) AS buchholz_score
      FROM tournament_matches tm
      JOIN tournament_participants op_tp
        ON op_tp.user_id =
             CASE
               WHEN tm.player1_id = ${participant.id} THEN tm.player2_id
               ELSE tm.player1_id
             END
        AND op_tp.tournament_id = ${tournamentId}
      WHERE tm.tournament_id = ${tournamentId}
        AND (tm.player1_id = ${participant.id} OR tm.player2_id = ${participant.id})
        AND tm.winner_id IS NOT NULL
    `;

    const buchholzScore = buchholzResult[0]?.buchholz_score || 0;

    await sql`
      UPDATE tournament_participants
      SET buchholz_score = ${buchholzScore}
      WHERE tournament_id = ${tournamentId}
      AND user_id = ${participant.id}
    `;
  }
};

const calculateSonneBornBergerScoresForSwissRound = async (
  tournamentId: number,
  participants: any[],
) => {
  for (let participant of participants) {
    const sonneBornBergerResult = await sql`
        SELECT COALESCE(SUM(op_tp.score), 0) AS sonneborn_berger_score
        FROM tournament_matches tm
        JOIN tournament_participants op_tp ON
         op_tp.user_id = tm.player2_id
         OR op_tp.user_id = tm.player1_id
         WHERE tm.tournament_id = ${tournamentId} 
         AND op_tp.tournament_id = ${tournamentId}
         AND tm.winner_id = ${participant.id}
         AND op_tp.user_id != ${participant.id}
      `;

    const sonneBornBergerScore =
      sonneBornBergerResult[0]?.sonneborn_berger_score || 0;

    await sql`UPDATE tournament_participants SET sonneborn_berger_score = ${sonneBornBergerScore}
      WHERE tournament_id = ${tournamentId} AND user_id = ${participant.id}
      `;
  }
};

const pairSwissRoundParticipants = async (
  participants: any[],
  tournamentId: number,
) => {
  const pairedParticipants = [];
  const used = new Set();

  for (let i = 0; i < participants.length; i++) {
    if (used.has(participants[i].id)) continue;

    let player1 = participants[i];
    let opponent = null;

    // Try to find a valid opponent for player1
    for (let j = i + 1; j < participants.length; j++) {
      if (used.has(participants[j].id)) continue;
      // const test = !(await hasPlayedBefore(player1.id, participants[j].id, tournamentId))
      // console.log('test',player1.username, participants[j].username, test);
      if (
        !(await hasPlayedBefore(player1.id, participants[j].id, tournamentId))
      ) {
        opponent = participants[j];
        console.log(
          "found valid match for",
          player1.username,
          "and",
          opponent.username,
        );
        break;
      }
    }

    // If no valid opponent is found, pair with the next available participant (last resort)
    if (!opponent) {
      console.log("allowing rematch last resort for player", player1.username);
      for (let j = i + 1; j < participants.length; j++) {
        if (used.has(participants[j].id)) continue;
        opponent = participants[j];
        console.log(
          "repeated match for",
          player1.username,
          "and",
          opponent.username,
        );
        break;
      }
    }

    pairedParticipants.push(player1);
    pairedParticipants.push(opponent);
    used.add(player1.id);
    used.add(opponent.id);
  }

  console.log("paired_participants", pairedParticipants);
  return pairedParticipants;
};

const hasPlayedBefore = async (
  playerId: number,
  opponentId: number,
  tournamentId: number,
): Promise<boolean> => {
  // This function should check the database to see if playerId and opponentId have been matched against each other in previous rounds of the tournament
  const query =
    await sql`SELECT id from tournament_matches WHERE tournament_id = ${tournamentId} AND status in ('completed', 'forfeited') AND (
      (player1_id = ${playerId} AND player2_id = ${opponentId}) OR (player1_id = ${opponentId} AND player2_id = ${playerId})
    ) LIMIT 1`;

  console.log(
    "query result for ",
    playerId,
    "and",
    opponentId,
    "",
    query,
    "",
    query.length,
  );

  return query.length > 0;
};

const advanceSwissTournamentToNextRound = async (
  tournamentId: number,
  currentRoundNumber: number,
  serverSocket: any,
) => {
  const matches = await getSwissTournamentMatches(
    tournamentId,
    currentRoundNumber,
  );
  const allMatchesCompleted = matches.every(
    (match: any) => match.winner_id != null,
  );
  const participants =
    await getSwissTournamentParticipantsByScore(tournamentId);

  const lastRoundNumber = Math.ceil(Math.log2(participants.length));

  const isLastRound = currentRoundNumber >= lastRoundNumber;

  console.log("isLastRound", isLastRound);
  if (allMatchesCompleted && !isLastRound) {
    await calculateBuchholzScoresForSwissRound(tournamentId, participants);
    await calculateSonneBornBergerScoresForSwissRound(tournamentId, participants);
    await createNextSwissRoundMatches(currentRoundNumber + 1, tournamentId);
    const lobbyData = await getSwissTournamentLobbyData(tournamentId);
    serverSocket
      .to(`tournament_${tournamentId}`)
      .emit("lobbyUpdate", lobbyData);
  } else if (allMatchesCompleted && isLastRound) {
    // tournament has ended
    await calculateBuchholzScoresForSwissRound(tournamentId, participants);
    await calculateSonneBornBergerScoresForSwissRound(
      tournamentId,
      participants,
    );
    console.log("this is the last round and match for swiss tournament");
    await markTournamentAsEndedAndCompleted(tournamentId);
    const lobbyData = await getSwissTournamentLobbyData(tournamentId);
    serverSocket
      .to(`tournament_${tournamentId}`)
      .emit("lobbyUpdate", lobbyData);
    serverSocket.to(`tournament_${tournamentId}`).emit("tournamentEnded");

    // const swissTournamentStandings = await getSwissTournamentFinalStandings(tournamentId);
    // if (winnerParticipant) {
    //   await sql`
    //           UPDATE tournaments
    //           SET winner_id = ${winnerParticipant.user_id}
    //           WHERE id = ${tournamentId}
    //         `;
    // }

    const allParticipants =
      await getSwissTournamentParticipantsByScore(tournamentId);

    // get Top 3 winners for the tournament
    const winners = await getSwissTournamentWinners(tournamentId);
    console.log("swiss winners", winners);
    assert(
      winners.length >= 3,
      "There should be at least 3 winners for the tournament",
    );
    const firstPlace = winners[0];
    const secondPlace = winners[1];
    const thirdPlace = winners[2];

    // update the tournament winner_id field in the tournaments table with the user_id of the winner
    await sql`UPDATE tournaments SET winner_id = ${firstPlace.id} WHERE id = ${tournamentId}`;

    const winnerMessage = `Congratulations! You have conquered the Saturday Spar Challenge. 1st Place out of ${allParticipants.length} competitors! Your skill and strategy paid off - Your name now stands at the top. Enjoy your rewards and bragging rights!`;
    const runnerUpMessage = `Congratulations! You secured 2nd Place out of ${allParticipants.length} players. You were one match away from the crown. The next tournament could be yours!`;
    const thirdPlaceMessage = `Congratulations! You earned 3rd Place in the Saturday Spar Challenge. A podium performance among ${allParticipants.length} competitors! You've proven you belong among the elite competitors.`;
    const participationMessage = `You battled in this week's Spar Tournament and made your mark. 🎖 Participation Reward: +2 Rating. Thanks for participating. Every tournament sharpends your edge.`;
    const nextTournamentMessage = `The next Saturday Spar Challenge is coming up! Sharpen your skills and get ready to compete for glory and prizes. Mark your calendar for Saturday 8PM and be there to claim your spot among the best!`;
    const cashPrizeMessage = `Your victory in the Saturday Spar Challenge has earned you ₵50.
Our team will contact you and credit your reward within 15 minutes. Congratulations on an outstanding performance.`;

    // send notification to all participants about participation reward and tournament results, also include the rating change for each participant in the notification
    for (const participant of allParticipants) {
      let ratingChange = await getRatingChangeForTournament(
        participant.id,
        tournamentId,
      );

      const participationReward = 2;
      ratingChange += participationReward; // add 2 rating points for participation

      const ratingMesssageTitle =
        ratingChange >= 0 ? "Rating Increased 📈" : "Rating Decreased 📉";
      const ratingMessage = `Your performance in the tournament has resulted in a rating change of ${ratingChange >= 0 ? "+" : ""}${ratingChange}. Keep competing to climb the leaderboard!. Your leaderboard position have been updated`;

      // update peak rating also to be max of current rating and peak rating

      const prevRatingResults = await sql`
        SELECT rating_after FROM ratings_history
        WHERE user_id = ${participant.id}
        ORDER BY created_at DESC
        LIMIT 1
      `;

      const prevRating =
        prevRatingResults.length > 0
          ? prevRatingResults[0].rating_after
          : participant.rating;
      const newRating = prevRating + ratingChange;

      const peakRating = Math.max(prevRating, newRating);

      console.log("prev rating", prevRating, "new rating", newRating);

      await sql.transaction((sql) => [
        sql`
            INSERT INTO ratings_history (user_id, tournament_id, rating_before, rating_change, rating_after)
            VALUES (${participant.id}, ${tournamentId}, ${prevRating}, ${ratingChange}, ${newRating})
          `,
        sql`UPDATE users SET rating = ${newRating} where id = ${participant.id}`,
        sql`UPDATE users SET peak_rating = ${peakRating} where id = ${participant.id}`,
      ]);

 

      console.log(
        `rating change for user ${participant.username} in tournament ${tournamentId}:`,
        ratingChange,
      );

      createNotification(
        participant.id,
        "tournament",
        ratingMesssageTitle,
        ratingMessage,
        "View Profile",
      );
      createNotification(
        participant.id,
        "tournament",
        "🏆 Tournament Complete!",
        participationMessage,
        "View Results",
      );

      if (!participant.is_rated) {
        await sql`
        UPDATE users
        SET is_rated = true
        WHERE id = ${participant.id}
        `;

        createNotification(
          participant.id,
          "tournament",
          "Your games are now rated! 🎉",
          "Your performance in this tournament has unlocked the ability for your games to be rated. Climb the leaderboard and show off your skills!",
          "View Leaderboard",
        );
      }

      // update tournaments played for each participant
      await sql`
        UPDATE users
        SET tournaments_played = tournaments_played + 1
        WHERE id = ${participant.id}
      `;

      // update tournaments won for the winner
      if (participant.id === firstPlace.id) {
        await sql`
          UPDATE users
          SET tournaments_won = tournaments_won + 1
          WHERE id = ${participant.id}
        `;
      }
    }

    createNotification(
      firstPlace.id,
      "tournament",
      "Saturday Spar Challenge Champion 🏆",
      winnerMessage,
      "Claim Prize",
    );
    createNotification(
      secondPlace.id,
      "tournament",
      "Saturday Spar Challenge Runner-Up 🥈",
      runnerUpMessage,
      "Claim Prize",
    );
    createNotification(
      thirdPlace.id,
      "tournament",
      "Saturday Spar Challenge Top 3 Finish 🥉",
      thirdPlaceMessage,
      "Claim Prize",
    );

    createNotification(
      firstPlace.id,
      "reward",
      "🥇 Gold Medal Awarded!",
      "You conquered every round and claimed 1st Place. This tournament belongs to you. A true Spar Champion.🥇 Medal added to your profile.",
      "Claim Prize",
    );
    createNotification(
      secondPlace.id,
      "reward",
      "🥈 Silver Medal Awarded!",
      "You fought your way to the Final and secured 2nd Place. An impressive feat among fierce competition. 🥈 Medal added to your profile.",
      "Claim Prize",
    );
    createNotification(
      thirdPlace.id,
      "reward",
      "🥉 Bronze Medal Awarded!",
      "You battled through tough matches and earned 3rd Place. A podium finish to be proud of! 🥉 Medal added to your profile.",
      "Claim Prize",
    );

    // createNotification(
    //   firstPlace.id,
    //   "reward",
    //   "💰 ₵50 Cash Prize Won!",
    //   cashPrizeMessage,
    //   "View Leaderboard"
    // );

    // update medals for top 3 winners
    // wrap in sql trasaction to ensure all medal updates are successful, if any of them fail, the transaction will be rolled back and no medals will be updated

    await sql.transaction((sql) => [
      sql`
      UPDATE users
      SET gold_medals = gold_medals + 1
      WHERE id = ${firstPlace.id}
    `,
      sql`
      UPDATE users
      SET silver_medals = silver_medals + 1
      WHERE id = ${secondPlace.id}
    `,
      sql`
      UPDATE users
      SET bronze_medals = bronze_medals + 1
      WHERE id = ${thirdPlace.id}
    `,
    ]);

    await createNextTournamentForNextWeek(tournamentId);
  }
};

const getSwissTournamentMatches = async (
  tournamentId: number,
  currentRoundNumber: number,
) => {
  const matches = await sql`
  SELECT id, winner_id, player1_id, player2_id
  FROM tournament_matches
  WHERE tournament_id = ${tournamentId}
  AND round_id = (SELECT id FROM tournament_rounds WHERE tournament_id = ${tournamentId} AND round_number = ${currentRoundNumber})
`;
  return matches;
};

const getSwissTournamentLobbyData = async (tournamentId: number) => {
  // Fetch tournament details
  const tournament = await sql`
   SELECT * FROM tournaments WHERE id = ${tournamentId}
 `;
  // Fetch participants with their global ranking
  const participants = await sql`
    SELECT
      u.id,
      u.username,
      u.image_url,
      u.is_rated,
      u.rating,
      tp.status,
      tp.score,
      tp.losses
    FROM users u
    JOIN tournament_participants tp ON u.id = tp.user_id
    WHERE tp.tournament_id = ${tournamentId}
    ORDER BY u.rating DESC
  `;

  // Fetch current round matches with player details and scores
  const matches = await sql`
    SELECT
      tr.round_number,
      tm.id,
      tm.game_id,
      tm.status,
      tm.winner_id,
      g.code,
      u1.id as player1_id,
      u2.id as player2_id,
      u1.username as player1_name,
      u1.image_url as player1_image,
      gp1.score as player1_score,
      u2.username as player2_name,
      u2.image_url as player2_image,
      gp2.score as player2_score
    FROM tournament_matches tm
    JOIN tournament_rounds tr ON tm.round_id = tr.id
    JOIN users u1 ON tm.player1_id = u1.id
    LEFT JOIN users u2 ON tm.player2_id = u2.id
    JOIN games g ON tm.game_id = g.id
    LEFT JOIN game_players gp1 ON g.id = gp1.game_id AND u1.id = gp1.user_id
    LEFT JOIN game_players gp2 ON g.id = gp2.game_id AND u2.id = gp2.user_id
    WHERE tm.tournament_id = ${tournamentId}
    ORDER BY tr.round_number ASC, tm.match_order ASC
  `;

  const gamesList =
    await sql`SELECT code as gamecode from games where id = ANY(${matches.map((m) => m.game_id)}::integer[])`;

  const codes = gamesList.map((gameData) => gameData.gamecode);
  const games = await getGamesByCodes(codes);

  let gamesMap: Record<string, any> = {};
  if (games) {
    gamesMap = Object.fromEntries(games.map((game) => [game.code, game]));
  }

  // Format rounds with aggregated player data
  const roundsMap: Record<number, any[]> = {};
  matches.forEach((match) => {
    if (!roundsMap[match.round_number]) {
      roundsMap[match.round_number] = [];
    }
    roundsMap[match.round_number].push({
      id: match.id,
      player1: {
        id: match.player1_id,
        name: match.player1_name,
        image_url: match.player1_image,
        score: match.player1_score || 0,
        winner: match.winner_id === match.player1_id ? true : false,
      },
      player2: {
        id: match.player2_id,
        name: match.player2_name,
        image_url: match.player2_image,
        score: match.player2_score || 0,
        winner: match.winner_id === match.player2_id ? true : false,
      },
      status: match.status,
      game_id: match.game_id,
      game_code: match.code,
      winner_id: match.winner_id,
      turn_ends_at: gamesMap[match.code]?.turn_ends_at,
      forfeiter_user_id: gamesMap[match.code]?.forfeited_by,
    });
  });

  const rounds = Object.entries(roundsMap).map(([round, matches]) => ({
    round: parseInt(round),
    matches,
  }));

  const standings = await getSwissTournamentStandings(tournamentId);

  return {
    success: true,
    tournament: tournament[0],
    participants,
    rounds,
    standings,
  };
};

const getSwissTournamentResultsForRound = async (
  tournamentId: number,
  roundNumber: number,
) => {
  // select all tournament participants for the tournament and order them by score descending, then by rating descending
  const results =
    await sql`SELECT u.id, u.username, u.image_url, tp.score, u.rating FROM users u JOIN tournament_participants tp ON u.id = tp.user_id WHERE tp.tournament_id = ${tournamentId} ORDER BY tp.score DESC, tp.buchholz_score DESC, u.rating DESC`;
  return results;
};

const getSwissTournamentFinalStandings = async (tournamentId: number) => {
  // select all tournament participants for the tournament and order them by score descending, then by buchholz score descending, then by rating descending
  const results =
    await sql`SELECT u.id, u.username, u.image_url, tp.score, tp.buchholz_score, u.rating FROM users u JOIN tournament_participants tp ON u.id = tp.user_id WHERE tp.tournament_id = ${tournamentId} ORDER BY tp.score DESC, tp.buchholz_score DESC, u.rating DESC`;
  return results;
};

// function to advance single elimination tournament to the next round, it will check if there are any matches that are completed in the current round, if all matches are completed, it will create the next round matches
const advanceSingleEliminationTournamentToNextRound = async (
  tournamentId: number,
  currentRoundNumber: number,
  serverSocket: any,
) => {
  const matches = await getSingleEliminationTournamentMatches(
    tournamentId,
    currentRoundNumber,
  );

  const allMatchesCompleted = matches.every((match) => match.winner_id != null);

  const active_participants =
    await getSingleEliminationTournamentParticipantsByStatus(
      tournamentId,
      "qualified",
    );

  const isLastRound = active_participants.length == 1;
  console.log("isLastRound", isLastRound);

  if (allMatchesCompleted && !isLastRound) {
    await createNextSingleEliminationRoundMatches(
      currentRoundNumber + 1,
      tournamentId,
    );

    const lobbyData =
      await getSingleEliminationTournamentLobbyData(tournamentId);

    serverSocket
      .to(`tournament_${tournamentId}`)
      .emit("lobbyUpdate", lobbyData);
  } else if (isLastRound) {
    // tournament has ended
    console.log("this is the last round and match");
    await markTournamentAsEndedAndCompleted(tournamentId);
    const winnerParticipant = active_participants.find(
      (p: any) => p.status == "qualified",
    );
    const lobbyData =
      await getSingleEliminationTournamentLobbyData(tournamentId);
    serverSocket
      .to(`tournament_${tournamentId}`)
      .emit("lobbyUpdate", lobbyData);
    serverSocket.to(`tournament_${tournamentId}`).emit("tournamentEnded");

    if (winnerParticipant) {
      await sql`
              UPDATE tournaments
              SET winner_id = ${winnerParticipant.user_id}
              WHERE id = ${tournamentId}
            `;
    }
    const allParticipants =
      await getSingleEliminationTournamentParticipants(tournamentId);

    // get Top 3 winners for the tournament
    const winners = await getSingleEliminationTournamentWinners(tournamentId);
    console.log("Single elimination winners", winners);
    // assert(
    //   winners.length >= 3,
    //   "There should be at least 3 winners for the tournament"
    // );
    const firstPlace = winners[0];
    const secondPlace = winners[1];
    const thirdPlace = winners[2];

    const winnerMessage = `Congratulations! You have conquered the Spar Weekend Championship. 1st Place out of ${allParticipants.length} competitors! Your skill and strategy paid off - Your name now stands at the top. Enjoy your rewards and bragging rights!`;
    const runnerUpMessage = `Congratulations! You secured 2nd Place out of ${allParticipants.length} players. You were one match away from the crown. The next tournament could be yours!`;
    const thirdPlaceMessage = `Congratulations! You earned 3rd Place in the Spar Weekend Tournament. A podium performance among ${allParticipants.length} competitors! You've proven you belong among the elite competitors.`;
    const participationMessage = `You battled in this week's Spar Tournament and made your mark. 🎖 Participation Reward: +2 Rating. Thanks for participating. Every tournament sharpends your edge.`;
    const nextTournamentMessage = `The next Spar Weekend Championship is coming up! Sharpen your skills and get ready to compete for glory and prizes. Mark your calendar for Friday 8PM and be there to claim your spot among the best!`;
    const cashPrizeMessage = `Your victory in the Spar Weekend Championship has earned you ₵50.
Our team will contact you and credit your reward within 15 minutes. Congratulations on an outstanding performance.`;

    // send notification to all participants about participation reward and tournament results, also include the rating change for each participant in the notification
    for (const participant of allParticipants) {
      let ratingChange = await getRatingChangeForTournament(
        participant.id,
        tournamentId,
      );

      const participationReward = 2;
      ratingChange += participationReward; // add 2 rating points for participation

      const ratingMesssageTitle =
        ratingChange >= 0 ? "Rating Increased 📈" : "Rating Decreased 📉";
      const ratingMessage = `Your performance in the tournament has resulted in a rating change of ${ratingChange >= 0 ? "+" : ""}${ratingChange}. Keep competing to climb the leaderboard!. Your leaderboard position have been updated`;

      // await sql`
      // UPDATE users
      // SET rating = rating + 2
      // WHERE id = ${participant.id}
      // `;

      // fetch the rating history for the previous rating before the tournament for the participant
      const prevRatingResults = await sql`
        SELECT rating_after FROM ratings_history
        WHERE user_id = ${participant.id}
        ORDER BY created_at DESC
        LIMIT 1
      `;

      const prevRating =
        prevRatingResults.length > 0
          ? prevRatingResults[0].rating_after
          : participant.rating;
      const newRating = prevRating + ratingChange;

      try {
        const peakRating = Math.max(prevRating, newRating);

        console.log("prev rating", prevRating, "new rating", newRating);

        await sql.transaction((sql) => [
          sql`
            INSERT INTO ratings_history (user_id, tournament_id, rating_before, rating_change, rating_after)
            VALUES (${participant.id}, ${tournamentId}, ${prevRating}, ${ratingChange}, ${newRating})
          `,
          sql`UPDATE users SET rating = ${newRating} where id = ${participant.id}`,
          sql`UPDATE users SET peak_rating = ${peakRating} where id = ${participant.id}`,
        ]);
      } catch (err) {
        console.error("Error inserting into ratings_history:", err);
      }

      //await sql`INSERT INTO ratings_history (user_id, tournament_id, rating_before, rating_change, rating_after) VALUES (${participant.id}, ${tournamentId}, 2, ${ratingChange}, '')`;

      // createNotification(
      //   participant.id,
      //   "tournament",
      //   "⏳ Next Tournament: Friday 8PM",
      //   nextTournamentMessage,
      //   "Register"
      // );

      console.log(
        `rating change for user ${participant.username} in tournament ${tournamentId}:`,
        ratingChange,
      );

      createNotification(
        participant.id,
        "tournament",
        ratingMesssageTitle,
        ratingMessage,
        "View Profile",
      );
      createNotification(
        participant.id,
        "tournament",
        "🏆 Tournament Complete!",
        participationMessage,
        "View Results",
      );

      if (!participant.is_rated) {
        await sql`
        UPDATE users
        SET is_rated = true
        WHERE id = ${participant.id}
        `;

        createNotification(
          participant.id,
          "tournament",
          "Your games are now rated! 🎉",
          "Your performance in this tournament has unlocked the ability for your games to be rated. Climb the leaderboard and show off your skills!",
          "View Leaderboard",
        );
      }

      // update tournaments played for each participant
      await sql`
        UPDATE users
        SET tournaments_played = tournaments_played + 1, last_tournament_at = NOW()
        WHERE id = ${participant.id}
      `;

      // update tournaments won for the winner
      if (participant.id === firstPlace.id) {
        await sql`
          UPDATE users
          SET tournaments_won = tournaments_won + 1
          WHERE id = ${participant.id}
        `;
      }

      // update podium finishes for the top 3 winners
      if (participant.id === firstPlace.id) {
        await sql`
          UPDATE users
          SET podium_finishes = podium_finishes + 1
          WHERE id = ${participant.id}
        `;
      } else if (participant.id === secondPlace.id) {
        await sql`
          UPDATE users
          SET podium_finishes = podium_finishes + 1
          WHERE id = ${participant.id}
        `;
      } else if (participant.id === thirdPlace.id) {
        await sql`
          UPDATE users
          SET podium_finishes = podium_finishes + 1
          WHERE id = ${participant.id}
        `;
      }
    }

    createNotification(
      firstPlace.id,
      "tournament",
      "Spar Weekend Tournament Champion 🏆",
      winnerMessage,
      "Claim Prize",
    );
    createNotification(
      secondPlace.id,
      "tournament",
      "Spar Weekend Tournament Runner-Up 🥈",
      runnerUpMessage,
      "Claim Prize",
    );
    createNotification(
      thirdPlace.id,
      "tournament",
      "Spar Weekend Tournament Top 3 Finish 🥉",
      thirdPlaceMessage,
      "Claim Prize",
    );

    createNotification(
      firstPlace.id,
      "reward",
      "🥇 Gold Medal Awarded!",
      "You conquered every round and claimed 1st Place. This tournament belongs to you. A true Spar Champion.🥇 Medal added to your profile.",
      "Claim Prize",
    );
    createNotification(
      secondPlace.id,
      "reward",
      "🥈 Silver Medal Awarded!",
      "You fought your way to the Final and secured 2nd Place. An impressive feat among fierce competition. 🥈 Medal added to your profile.",
      "Claim Prize",
    );
    createNotification(
      thirdPlace.id,
      "reward",
      "🥉 Bronze Medal Awarded!",
      "You battled through tough matches and earned 3rd Place. A podium finish to be proud of! 🥉 Medal added to your profile.",
      "Claim Prize",
    );

    // createNotification(
    //   firstPlace.id,
    //   "reward",
    //   "💰 Cash Prize Won!",
    //   cashPrizeMessage,
    //   "View Leaderboard"
    // );

    // update medals for top 3 winners
    // wrap in sql trasaction to ensure all medal updates are successful, if any of them fail, the transaction will be rolled back and no medals will be updated

    await sql.transaction((sql) => [
      sql`
      UPDATE users
      SET gold_medals = gold_medals + 1
      WHERE id = ${firstPlace.id}
    `,
      sql`
      UPDATE users
      SET silver_medals = silver_medals + 1
      WHERE id = ${secondPlace.id}
    `,
      sql`
      UPDATE users
      SET bronze_medals = bronze_medals + 1
      WHERE id = ${thirdPlace.id}
    `,
    ]);

    // create next tournament for the next week with the same date and time (7days later) and same game, and same tournament type, and same max participants, and same entry fee, and same prize pool, and same is_rated, and same is_private, and same is_invite_only, and same is_team_tournament, and same team_size, and same team_score_type, and same team_score_limit, and same team_score_increment, and same team_score_decrement, and same team_score_reset_on_win, and same team_score_reset_on_loss, and same team_score_reset_on_draw, and same team_score_reset_on_forfeit, and same team_score_reset_on_disconnect, and same team_score_reset_on_timeout, and same team_score_reset_on_abandonment

    await createNextTournamentForNextWeek(tournamentId);
  } else {
    // if not last round and all matches are not yet completed
  }
};

const createNextTournamentForNextWeek = async (tournamentId: number) => {
  const tournament =
    await sql`SELECT * FROM tournaments WHERE id = ${tournamentId}`;
  const newTournamentStartDate = new Date(tournament[0].start_date);
  const newTournamentRegistrationClosingDate = new Date(
    tournament[0].registration_closing_date,
  );
  newTournamentStartDate.setDate(newTournamentStartDate.getDate() + 7); // add 7 days
  newTournamentRegistrationClosingDate.setDate(
    newTournamentRegistrationClosingDate.getDate() + 7,
  ); // add 7 days

  await sql`INSERT INTO tournaments (name, description, start_date, format, prize, is_featured, registration_fee, registration_closing_date, difficulty)
    VALUES (${tournament[0].name}, ${tournament[0].description}, ${newTournamentStartDate}, ${tournament[0].format}, ${tournament[0].prize}, ${tournament[0].is_featured}, ${tournament[0].registration_fee}, ${newTournamentRegistrationClosingDate}, ${tournament[0].difficulty})
  `;
};

const getSingleEliminationTournamentWinners = async (tournamentId: number) => {
  const winners = await sql`SELECT
  u.id,
  u.username as name,
  u.image_url,
  COALESCE(COUNT(tm.id),0) AS wins
FROM tournament_participants tp
JOIN users u
  ON u.id = tp.user_id
LEFT JOIN tournament_matches tm
  ON tm.tournament_id = tp.tournament_id
  AND tm.winner_id = u.id
WHERE tp.tournament_id = ${tournamentId}
GROUP BY u.id, u.username, u.image_url
ORDER BY wins DESC LIMIT 3`;
  return winners;
};

const getSwissTournamentWinners = async (tournamentId: number) => {
  const winners =
    await sql`SELECT u.id, u.username as name, u.image_url, tp.score FROM users u JOIN tournament_participants tp ON u.id = tp.user_id WHERE tp.tournament_id = ${tournamentId} ORDER BY tp.score DESC, tp.buchholz_score DESC, tp.sonneborn_berger_score DESC, u.rating DESC LIMIT 3`;
  return winners;
};

const getRatingChangeForTournament = async (
  userId: number,
  tournamentId: number,
) => {
  let ratingChange = 0;
  const ratingChanges = await sql`SELECT
   rating_change
   FROM rating_changes
   WHERE user_id = ${userId} AND tournament_id = ${tournamentId}
  `;

  console.log("rating_changes", ratingChanges);
  for (let ratingChangeData of ratingChanges) {
    ratingChange += ratingChangeData.rating_change;
  }

  return ratingChange;
};

// get the winner in a single elimination tournament
const getSingleEliminationTournamentWinner = async (tournamentId: number) => {
  const winner = await sql`
      SELECT user_id
      FROM tournament_participants
      WHERE tournament_id = ${tournamentId} AND status = 'qualified'
      LIMIT 1
  `;
  return winner[0];
};

// get all matches with status inprogress in a single elimination tournament
const getSingleElimationTournamentOngoingMatches = async (
  tournamentId: number,
  currentRoundNumber: number,
) => {
  const ongoingMatches = await sql`
  SELECT tm.id
  FROM tournament_matches tm
  JOIN tournament_rounds tr ON tm.round_id = tr.id
  WHERE tm.tournament_id = ${tournamentId}
  AND tr.round_number = ${currentRoundNumber}
  AND tm.status IN ('in_progress', 'pending')
`;
  return ongoingMatches;
};

const getSingleEliminationTournamentMatches = async (
  tournamentId: number,
  currentRoundNumber: number,
) => {
  const matches = await sql`
  SELECT id, winner_id, player1_id, player2_id
  FROM tournament_matches
  WHERE tournament_id = ${tournamentId}
  AND round_id = (SELECT id FROM tournament_rounds WHERE tournament_id = ${tournamentId} AND round_number = ${currentRoundNumber})
`;
  return matches;
};

const getSwissTournamentStandings = async (tournamentId: number) => {
  const standings =
    await sql`SELECT u.id, u.username, u.image_url, tp.score, tp.losses, tp.status, tp.buchholz_score, tp.sonneborn_berger_score, u.rating FROM users u JOIN tournament_participants tp ON u.id = tp.user_id WHERE tp.tournament_id = ${tournamentId} ORDER BY tp.score DESC, tp.buchholz_score DESC, tp.sonneborn_berger_score DESC, u.rating DESC`;
  return standings;
};

const getSingleEliminationTournamentStandings = async (
  tournamentId: number,
  tournamentStatus: string,
) => {
  let standings: any[] = [];

  if (tournamentStatus === "completed") {
    standings = await sql`SELECT
    u.id,
    u.username,
    u.image_url,
    u.rating,
    tp.status,
    COALESCE(COUNT(tm.id),0) AS num_wins
  FROM tournament_participants tp
  JOIN users u
    ON u.id = tp.user_id
  LEFT JOIN tournament_matches tm
    ON tm.tournament_id = tp.tournament_id
    AND tm.winner_id = u.id
  WHERE tp.tournament_id = ${tournamentId}
  GROUP BY u.id, u.username, u.image_url, tp.status
  ORDER BY num_wins DESC, u.rating DESC`;
  }

  return standings;
};

export {
  createNextSingleEliminationRoundMatches,
  createSingleEliminationRound,
  createGameCardsForMatch,
  getSingleEliminationTournamentParticipantsByStatus,
  getSingleEliminationTournamentParticipants,
  createSingleEliminationByeMatch,
  createSingleEliminationMatch,
  createTwoPlayerMatch,
  createByeMatch,
  createMatchGamePlayer,
  createTwoPlayerMatchGamePlayers,
  updateSingleEliminationMatchResults,
  updateSwissMatchResults,
  advanceSingleEliminationTournamentToNextRound,
  getSingleEliminationTournamentWinner,
  getSingleElimationTournamentOngoingMatches,
  getSingleEliminationTournamentMatches,
  advanceSwissTournamentToNextRound,
  getSwissTournamentFinalStandings,
  getSingleEliminationTournamentStandings,
  getSwissTournamentStandings,
  getSwissTournamentLobbyData,
  getSwissTournamentResultsForRound,
  getSwissTournamentWinners,
  getSingleEliminationTournamentWinners
};
