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
exports.challengeService = exports.emitToUser = exports.expiredChallenges = exports.matchForfeiter = exports.matchmaker = exports.FRONTEND_URL = exports.serverSocket = exports.redis = exports.resend = exports.app = exports.mixpanel = void 0;
exports.rebuildRatingHistory = rebuildRatingHistory;
const express_1 = __importDefault(require("express"));
const resend_1 = require("resend");
const dotenv_1 = __importDefault(require("dotenv"));
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const cors_1 = __importDefault(require("cors"));
const socket_io_1 = require("socket.io");
const path_1 = __importDefault(require("path"));
const http_1 = __importDefault(require("http"));
const auth_1 = __importDefault(require("./routes/auth"));
const game_1 = __importDefault(require("./routes/game"));
const friends_1 = __importDefault(require("./routes/friends"));
const errorHandler_1 = __importDefault(require("./middlewares/errorHandler"));
//import notFoundMiddleware from './middlewares/notFoundMiddleware';
const client_s3_1 = require("@aws-sdk/client-s3");
const users_1 = __importDefault(require("./routes/users"));
const messages_1 = __importDefault(require("./routes/messages"));
const cards_1 = __importDefault(require("./routes/cards"));
const matchmaking_1 = __importDefault(require("./routes/matchmaking"));
const leaderboard_1 = __importDefault(require("./routes/leaderboard"));
const analytics_1 = __importDefault(require("./routes/analytics"));
const tournaments_1 = __importDefault(require("./routes/tournaments"));
const notifications_1 = __importDefault(require("./routes/notifications"));
const matchhistory_1 = __importDefault(require("./routes/matchhistory"));
const profile_1 = __importDefault(require("./routes/profile"));
const wallet_1 = __importDefault(require("./routes/wallet"));
const payout_1 = __importDefault(require("./routes/payout"));
const webhook_1 = __importDefault(require("./routes/webhook"));
const challenges_1 = __importDefault(require("./routes/challenges"));
const presence_1 = __importDefault(require("./routes/presence"));
const achievements_1 = __importDefault(require("./routes/achievements"));
const matchmaking_2 = __importDefault(require("./services/matchmaking"));
const socketHandler_1 = require("./socketHandler");
const ioredis_1 = __importDefault(require("ioredis"));
const db_1 = __importDefault(require("./config/db"));
const mixpanel_1 = __importDefault(require("mixpanel"));
const matchForfeiter_1 = __importDefault(require("./services/matchForfeiter"));
const perf_hooks_1 = require("perf_hooks");
//import { TwilioClient } from "./config/twilio";
const smsService_1 = require("./services/smsService");
const express_async_handler_1 = __importDefault(require("express-async-handler"));
const tournament_1 = require("./services/tournament");
const matchExpired_1 = __importDefault(require("./services/matchExpired"));
const notification_1 = require("./services/notification");
const utils_1 = require("./utils");
const presenceService_1 = require("./services/presenceService");
const console_1 = require("console");
const challengeService_1 = require("./services/challengeService");
const tournament_2 = require("./utils/tournament");
//import admin from "firebase-admin"
const cron = require("node-cron");
const admin = require("firebase-admin");
const { getMessaging } = require("firebase-admin/messaging");
//console.log('admin', admin);
const h = (0, perf_hooks_1.monitorEventLoopDelay)();
h.enable();
let last = process.cpuUsage();
exports.mixpanel = mixpanel_1.default.init(process.env.MIXPANEL_TOKEN);
dotenv_1.default.config();
exports.app = (0, express_1.default)();
const serviceAccount = require(path_1.default.join(__dirname, "../private_keys/serviceAccountKey.json"));
// const options = {
//   key: fs.readFileSync("certs/192.168.43.218-key.pem"),
//   cert: fs.readFileSync("certs/192.168.43.218.pem"),
// }
console.log("test");
const redisConfig = {
    host: "127.0.0.1",
    port: 6379,
};
admin.initializeApp({
    credential: admin.cert(serviceAccount),
});
const testPushNotification = () => __awaiter(void 0, void 0, void 0, function* () {
    yield getMessaging().send({
        token: "",
        notification: {
            title: "Spar Tournament",
            body: "Your match starts in 15 minutes",
        },
    });
});
// export const sendPushNotification = async(token: string, title: string, body: string, link:string = 'https://www.sparplay.com/tournaments') => {
//   try {
//     const message = {
//       token: token,
//       data: {
//         title,
//         body,
//         link: link
//       },
//     };
//     const response = await getMessaging().send(message);
//     console.log("Successfully sent push notification:", response);
//   } catch (error) {
//     console.error("Error sending push notification:", error);
//   }
// }
function rebuildRatingHistory(sql) {
    return __awaiter(this, void 0, void 0, function* () {
        // 1. fetch all users
        const users = yield sql `
    SELECT id FROM users
    ORDER BY id
  `;
        // 2. fetch all tournaments in chronological order
        const tournaments = yield sql `
    SELECT id, end_date
    FROM tournaments
    WHERE status = 'completed'
    ORDER BY end_date ASC
  `;
        for (const user of users) {
            let prevRating = 1000;
            for (const tournament of tournaments) {
                const tournamentId = tournament.id;
                // 3. check if user participated
                const participation = yield sql `
        SELECT 1
        FROM tournament_participants
        WHERE user_id = ${user.id}
          AND tournament_id = ${tournamentId}
        LIMIT 1
      `;
                if (participation.length === 0)
                    continue;
                // 4. check if tournament has rating changes for this user
                const ratingChanges = yield sql `
        SELECT COALESCE(SUM(rating_change), 0) AS total_change
        FROM rating_changes
        WHERE user_id = ${user.id}
          AND tournament_id = ${tournamentId}
      `;
                const ratingChange = Number(ratingChanges[0].total_change || 0);
                // skip empty tournaments
                if (ratingChange === 0)
                    continue;
                const ratingBefore = prevRating;
                const ratingAfter = prevRating + ratingChange;
                // 5. insert history (idempotent)
                yield sql `
        INSERT INTO ratings_history (
          user_id,
          tournament_id,
          rating_before,
          rating_after,
          rating_change,
          created_at
        )
        VALUES (
          ${user.id},
          ${tournamentId},
          ${ratingBefore},
          ${ratingAfter},
          ${ratingChange},
          ${tournament.end_date}
        )
        ON CONFLICT (user_id, tournament_id)
        DO UPDATE SET
          rating_before = EXCLUDED.rating_before,
          rating_after = EXCLUDED.rating_after,
          rating_change = EXCLUDED.rating_change,
          created_at = EXCLUDED.created_at
      `;
                // 6. update running rating
                prevRating = ratingAfter;
            }
        }
        console.log("Rating history rebuilded successfully for all users and tournaments.");
    });
}
// cron.schedule("* * * * *", async () => {
//   console.log('Checking tournaments...');
//   const now = new Date();
//   console.log('date', now.toISOString());
//   const bufferTime = 1 * 60 * 1000; // 1 minute buffer time
//   try{
//     const tournaments = await getAllUpcomingTournaments();
//     console.log('upcoming tournaments', tournaments);
//     for (const tournament of tournaments) {
//       const registrationCloseTime = new Date(tournament.registration_closing_date);
//       const startTime = new Date(tournament.start_date);
//       console.log(`Tournament ${tournament.name} - Registration Close: ${registrationCloseTime.toISOString()}, Start Time: ${startTime.toISOString()}`);
//       // add some buffer time to ensure registration is closed before starting the tournament
//       if (now.getTime() >= registrationCloseTime.getTime() + bufferTime && !tournament.registration_closed) {
//         console.log(`Closing registration for tournament ${tournament.name}`);
//         await closeTournamentRegistration(tournament.id);
//       }
//         if (now.getTime() >= startTime.getTime() && !tournament.started) {
//           console.log(`Starting tournament ${tournament.name}`);
//           await startTournament(tournament.id);
//         }
//     }
//   }catch(error){
//     console.error('Error checking tournaments:', error);
//   }
// });
cron.schedule("52 19 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Checking tournaments regsitration closure...");
    const now = new Date();
    console.log("date", now.toISOString());
    const bufferTime = 1 * 60 * 1000; // 1 minute buffer time
    try {
        const tournaments = yield (0, tournament_1.getAllUpcomingTournaments)();
        console.log("upcoming tournaments", tournaments);
        for (const tournament of tournaments) {
            const registrationCloseTime = new Date(tournament.registration_closing_date);
            const startTime = new Date(tournament.start_date);
            console.log(`Tournament ${tournament.name} - Registration Close: ${registrationCloseTime.toISOString()}, Start Time: ${startTime.toISOString()}`);
            // add some buffer time to ensure registration is closed before starting the tournament
            if (now.getTime() >= registrationCloseTime.getTime() + bufferTime &&
                !tournament.registration_closed) {
                console.log(`Closing registration for tournament ${tournament.name}`);
                yield (0, tournament_1.closeTournamentRegistration)(tournament.id);
            }
        }
    }
    catch (error) {
        console.error("Error checking tournaments:", error);
    }
}));
cron.schedule("0 20 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Checking tournaments start times...");
    const now = new Date();
    console.log("date", now.toISOString());
    const bufferTime = 1 * 60 * 1000; // 1 minute buffer time
    try {
        const tournaments = yield (0, tournament_1.getAllUpcomingTournaments)();
        console.log("upcoming tournaments", tournaments);
        for (const tournament of tournaments) {
            const registrationCloseTime = new Date(tournament.registration_closing_date);
            const startTime = new Date(tournament.start_date);
            console.log(`Tournament ${tournament.name} - Registration Close: ${registrationCloseTime.toISOString()}, Start Time: ${startTime.toISOString()}`);
            if (now.getTime() >= startTime.getTime() && !tournament.started) {
                console.log(`Starting tournament ${tournament.name}`);
                yield (0, tournament_1.startTournament)(tournament.id);
            }
        }
    }
    catch (error) {
        console.error("Error checking tournaments:", error);
    }
}));
cron.schedule("30 18 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Checking if any tournaments is starting today and sending notifications...");
    const now = new Date();
    console.log("date", now.toISOString());
    const bufferTime = 1 * 60 * 1000; // 1 minute buffer time
    try {
        const tournaments = yield (0, tournament_1.getAllUpcomingTournaments)();
        console.log("upcoming tournaments", tournaments);
        for (const tournament of tournaments) {
            const startTime = new Date(tournament.start_date);
            // tournaments usually start at 8PM, so we check around 7:30PM to send notifications to users
            if (now.getDate() === startTime.getDate() &&
                now.getMonth() === startTime.getMonth() &&
                now.getFullYear() === startTime.getFullYear()) {
                console.log(`Sending notifications for tournament ${tournament.name} starting today`);
                // send notifications to users about the tournament starting today
                // you can implement a function to send notifications here, e.g. sendTournamentStartNotifications(tournament);
                // sendTournamentStartNotifications(tournament);
                sendTournamentStartPushNotifications(tournament);
            }
        }
    }
    catch (error) {
        console.error("Error checking tournaments:", error);
    }
}));
const sendTournamentStartPushNotifications = (tournament) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const users = yield (0, db_1.default) `
        SELECT id, username FROM users
    `;
        //sendPushNotification(user.push_token, tournament.name , `Just a reminder that the ${tournament.name} tournament starts today at ${new Date(tournament.start_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, link)
        const link = `https://sparplay.com/tournaments/${tournament.id}`;
        const message = `Just a reminder that the ${tournament.name} starts today at ${new Date(tournament.start_date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
        for (const user of users) {
            (0, notification_1.sendNotificationToUser)(user.id, tournament.name, message, link);
        }
    }
    catch (error) {
        console.error("Error sending tournament start push notifications:", error);
    }
});
const sendTournamentStartNotifications = (tournament) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // const testId = 48;
        const users = yield (0, db_1.default) `
        SELECT username, phone, push_token FROM users WHERE phone IS NOT NULL
    `;
        // if its friday then the cash prize is 30ghc, if its saturday then the cash prize is 90ghc with first position getting 60ghc and second position getting 30ghc, if its sunday then there is no cash prize you can customize the message based on the tournament details
        const tournamentDate = new Date(tournament.start_date);
        const dayOfWeek = tournamentDate.getDay(); // 0 = Sunday, 5 = Friday, 6 = Saturday
        let prizeMessage = "";
        const entryMessage = Number(tournament.registration_fee) === 0
            ? "Free"
            : `GHS ${Number(tournament.registration_fee)}`;
        switch (dayOfWeek) {
            case 5: // Friday
                prizeMessage = "💰 Prize Pool: GHS 30 winner-takes-all!";
                break;
            case 6: // Saturday
                prizeMessage =
                    "🏆 Prize Pool: GHS 90! 1st Place wins GHS 60 and 2nd Place wins GHS 30.";
                break;
            case 0: // Sunday
                prizeMessage =
                    "🎮 This is our free community tournament. No cash prizes, just fun, bragging rights, and a chance to sharpen your skills!";
                break;
            default:
                prizeMessage = "";
        }
        for (const user of users) {
            // const messageTemplate = `Hi ${user.username}! Just a reminder that the ${tournament.name} tournament starts today at ${new Date(tournament.start_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Don't forget to join the lobby before the start time to avoid forfeiting. Register now on sparplay.com/tournaments/${tournament.id} if you haven't already!`;
            const messageTemplate = `Hi ${user.username}!

Just a reminder that the ${tournament.name} tournament starts today at ${tournamentDate.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
            })}.

🎮 Format: ${tournament.format}
🎟️ Entry: ${entryMessage}

${prizeMessage}

Be sure to join the lobby before the start time to avoid forfeiting your spot.

Register now: sparplay.com/tournaments/${tournament.id} if you want to participate!`;
            const phone = "233" + user.phone.substr(1);
            console.log("realphone", phone);
            yield (0, smsService_1.sendSMS)(phone, messageTemplate);
            if (user.push_token) {
                //  sendPushNotification(user.push_token, tournament.name , messageTemplate)
            }
        }
    }
    catch (error) {
        console.error("Error sending tournament start notifications:", error);
    }
});
const server = http_1.default.createServer(exports.app);
exports.resend = new resend_1.Resend(process.env.RESEND_API_KEY);
exports.redis = new ioredis_1.default(redisConfig);
exports.serverSocket = new socket_io_1.Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"],
    },
});
exports.FRONTEND_URL = process.env.NODE_ENV === "production"
    ? process.env.FRONTEND_URL_PROD
    : process.env.FRONTEND_URL_DEV;
//Middlewares
exports.app.use((0, cors_1.default)());
exports.app.use("/api/webhooks", webhook_1.default);
exports.app.use(express_1.default.json());
exports.app.use(express_1.default.urlencoded({ extended: false }));
exports.app.use((0, cookie_parser_1.default)());
exports.app.use("/api/auth", auth_1.default);
exports.app.use("/api/games", game_1.default);
exports.app.use("/api/friends", friends_1.default);
exports.app.use("/api/users", users_1.default);
exports.app.use("/api/messages", messages_1.default);
exports.app.use("/api/cards", cards_1.default);
exports.app.use("/api/matchmaking", matchmaking_1.default);
exports.app.use("/api/matchhistory", matchhistory_1.default);
exports.app.use("/api/leaderboard", leaderboard_1.default);
exports.app.use("/api/profile", profile_1.default);
exports.app.use("/api/tournaments", tournaments_1.default);
exports.app.use("/api/notifications", notifications_1.default);
exports.app.use("/api/wallet", wallet_1.default);
exports.app.use("/api/payout-method", payout_1.default);
exports.app.use("/api/challenges", challenges_1.default);
exports.app.use("/api/presence", presence_1.default);
exports.app.use("/api/analytics", analytics_1.default);
exports.app.use("/api/achievements", achievements_1.default);
//app.use(notFoundMiddleware);
exports.app.post("/api/test-sms", (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { phone } = req.body;
    yield (0, smsService_1.sendSMS)(phone, "Test SMS from SparPlay 🔥");
    res.json({ success: true });
})));
exports.app.get('/api/update-podium-finishes', (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // fetch all tournaments that have ended
        const tournaments = yield (0, db_1.default) `
      SELECT id, format, status, winner_id FROM tournaments WHERE end_date < NOW()
    `;
        for (const tournament of tournaments) {
            const tournamentId = tournament.id;
            console.log(`Updating podium finishes for tournament ${tournamentId}`);
            let winners = [];
            if (tournament.format == 'Single Elimination') {
                winners = yield (0, tournament_2.getSingleEliminationTournamentWinners)(tournamentId);
            }
            else if (tournament.format == 'Swiss') {
                winners = yield (0, tournament_2.getSwissTournamentWinners)(tournamentId);
            }
            // iterate over top three winners
            for (let winner of winners) {
                console.log('winner', winner);
                yield (0, db_1.default) `update users set podium_finishes = podium_finishes + 1 where id = ${winner.id}`;
            }
        }
        // fetch the top 3 players for this tournament
        res.json({ success: true, message: 'Podium finishes updated successfully.' });
    }
    catch (error) {
        console.error('Error updating podium finishes:', error);
        res.status(500).json({ success: false, message: 'Failed to update podium finishes.' });
    }
})));
exports.app.get('/api/update-last-tournament-attended', (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // fetch all users  // fetch all tournaments that have ended
        const tournaments = yield (0, db_1.default) `
      SELECT id, format, status, winner_id, end_date FROM tournaments WHERE end_date < NOW()
    `;
        for (const tournament of tournaments) {
            const tournamentId = tournament.id;
            console.log(`Updating last tournament attended for tournament ${tournamentId}`);
            // fetch all participants for this tournament
            const tournamentParticipants = yield (0, db_1.default) `
        SELECT user_id FROM tournament_participants WHERE tournament_id = ${tournamentId}
      `;
            console.log('tournamentParticipants', tournamentParticipants);
            for (const participant of tournamentParticipants) {
                yield (0, db_1.default) `update users set last_tournament_at = ${tournament.end_date} where id = ${participant.user_id}`;
            }
        }
        //console.log('participants', participants)
        res.json({ success: true, message: 'Last tournament attended updated successfully.' });
    }
    catch (error) {
        console.error('Error updating last tournament attended:', error);
        res.status(500).json({ success: false, message: 'Failed to update last tournament attended.' });
    }
})));
exports.app.get("/api/rebuild-rating-history", (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    yield rebuildRatingHistory(db_1.default);
    res.json({ success: true });
})));
//test a push notification route
exports.app.post("/api/test-push-notification", (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { user_id } = req.body;
    yield (0, notification_1.sendNotificationToUser)(user_id, "Test Notification from SparPlay 🔥", "This is a test push notification");
    res.json({ success: true });
})));
exports.app.post("/api/send-tournament-notification", (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { tournamentName } = req.body;
    try {
        const users = yield (0, db_1.default) `
          SELECT username, phone FROM users WHERE phone IS NOT NULL
      `;
        for (const user of users) {
            const messageTemplate = `Hi ${user.username}!, Spar Weekend Championship kicks off Friday 7PM. Test your skills, compete with others and win ₵50 cash. Register now at https://sparplay.com`;
            const phone = "233" + user.phone.substr(1);
            console.log("original no", user.phone);
            console.log("realphone", phone);
            yield (0, smsService_1.sendSMS)(phone, messageTemplate);
        }
        res.json({
            success: true,
            message: "Tournament notifications sent successfully",
        });
    }
    catch (error) {
        console.error("Error sending tournament notifications:", error);
    }
})));
exports.app.post("/api/tournament-notification-reminder", (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { tournamentName } = req.body;
    try {
        const users = yield (0, db_1.default) `
          SELECT username, phone FROM users WHERE phone IS NOT NULL
      `;
        for (const user of users) {
            const messageTemplate = `Hi ${user.username}! The Sunday Community Tournament begins at 8PM. Format: Swiss Round. 
Challenge top players & compete for the 1st postion on the leaderboard. Register now on sparplay.com/tournaments/81 and don't miss out on the action! See you there!`;
            const phone = "233" + user.phone.substr(1);
            console.log("realphone", phone);
            yield (0, smsService_1.sendSMS)(phone, messageTemplate);
        }
    }
    catch (error) {
        console.error("Error sending tournament reminder notifications:", error);
    }
    res.json({
        success: true,
        message: "Tournament reminder notifications sent successfully",
    });
})));
exports.app.post("/api/tournament-notification-reminder-final", (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { tournamentName } = req.body;
    try {
        const users = yield (0, db_1.default) `
          SELECT username, phone FROM users WHERE phone IS NOT NULL
      `;
        for (const user of users) {
            const messageTemplate = `Hi ${user.username}!The Friday Spar Tournament begins at 8PM today. Format: Single Elimination. Register now: sparplay.com/tournaments/82 if you wish to participate`;
            const phone = "233" + user.phone.substr(1);
            console.log("original phone", user.phone);
            console.log("realphone", phone);
            yield (0, smsService_1.sendSMS)(phone, messageTemplate);
        }
    }
    catch (error) {
        console.error("Error sending tournament reminder notifications:", error);
    }
    res.json({
        success: true,
        message: "Tournament reminder notifications sent successfully",
    });
})));
exports.app.post("/api/save-phone", (0, express_async_handler_1.default)((req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const users = yield (0, db_1.default) `
        SELECT username, phone
        FROM users
        WHERE phone IS NOT NULL
      `;
        const recipients = users
            .map((user) => {
            const originalPhone = String(user.phone).trim();
            let phone;
            if (originalPhone.startsWith("0")) {
                phone = "233" + originalPhone.substring(1);
            }
            else if (originalPhone.startsWith("233")) {
                phone = originalPhone;
            }
            else if (originalPhone.startsWith("+233")) {
                phone = originalPhone.substring(1);
            }
            else {
                phone = null;
            }
            return {
                username: user.username,
                phone,
                originalPhone,
            };
        })
            .filter((user) => user.phone);
        const fs = require("fs");
        const path = require("path");
        const filePath = path.join(__dirname, "tournament_recipients.json");
        fs.writeFileSync(filePath, JSON.stringify(recipients, null, 2), "utf8");
        console.log(`Saved ${recipients.length} recipients to ${filePath}`);
        res.json({
            success: true,
            message: "Tournament recipients exported successfully",
            total: recipients.length,
            file: "tournament_recipients.json",
        });
    }
    catch (error) {
        console.error("Error exporting tournament recipients:", error);
        res.status(500).json({
            success: false,
            message: "Failed to export tournament recipients",
        });
    }
})));
exports.app.use(errorHandler_1.default);
const s3Client = new client_s3_1.S3Client({
    region: process.env.AWS_REGION,
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
});
function uploadFileToS3(bucketName, fileName, fileContent) {
    return __awaiter(this, void 0, void 0, function* () {
        const command = new client_s3_1.PutObjectCommand({
            Bucket: bucketName,
            Key: fileName,
            Body: fileContent,
        });
        try {
            const response = yield s3Client.send(command);
            console.log(`File uploaded successfully. ${response.$metadata.httpStatusCode}`);
        }
        catch (error) {
            console.error("Error uploading file:", error);
        }
    });
}
// Websocket's connection to the server to allow bidirectional communication
const port = process.env.PORT || 5000;
server.listen(port, () => {
    console.log(`[server]: Server is running at http://localhost:${port}`);
    console.log(`[server]: Environment: ${process.env.NODE_ENV}`);
});
exports.matchmaker = new matchmaking_2.default(exports.redis, utils_1.createMatchmakerMatch);
exports.matchForfeiter = new matchForfeiter_1.default(exports.serverSocket);
exports.expiredChallenges = new matchExpired_1.default(exports.serverSocket);
exports.emitToUser = (0, utils_1.createEmitToUser)(exports.serverSocket, exports.redis);
exports.challengeService = new challengeService_1.ChallengeService({
    redis: exports.redis,
    emitToUser: exports.emitToUser,
    getPlayerProfile: utils_1.getPlayerProfile,
    createChallengeGame: utils_1.createChallengeGame,
});
exports.matchmaker.on("matchFound", (match) => __awaiter(void 0, void 0, void 0, function* () {
    console.log(`Match found for users ${match.user1} and ${match.user2}. Game code: ${match.code}`);
    console.log("match", match.code);
    const players = match.players.map((player) => ({
        user_id: player.user.id,
        username: player.user.username,
        rating: player.user.rating,
        image_url: player.user.image_url,
        position: player.position,
    }));
    (0, console_1.assert)(players.length === 2, "Expected exactly 2 players in the match");
    const [player1, player2] = players;
    console.log("players", players);
    console.log("player1", player1);
    console.log("player2", player2);
    // You can add additional logic here, such as notifying the users via WebSocket or other means.
    const matchMakingResult = {
        code: match.code,
        players: [
            {
                user_id: player1.user_id,
                rating: player1.rating,
                username: player1.username,
                image_url: player1.image_url,
                position: player1.position,
            },
            {
                user_id: player2.user_id,
                rating: player2.rating,
                username: player2.username,
                image_url: player2.image_url,
                position: player2.position,
            },
        ],
    };
    console.log("matchMakingResult", matchMakingResult);
    // Get user connection IDs from Redis
    const user1Connections = yield exports.redis.zrange((0, presenceService_1.connectionsKey)(String(player1.user_id)), 0, -1);
    const user2Connections = yield exports.redis.zrange((0, presenceService_1.connectionsKey)(String(player2.user_id)), 0, -1);
    // Emit match found to all active connections for both users
    for (const socketId of user1Connections) {
        exports.serverSocket.to(socketId).emit("matchmaking:found", matchMakingResult);
    }
    for (const socketId of user2Connections) {
        exports.serverSocket.to(socketId).emit("matchmaking:found", matchMakingResult);
    }
}));
(0, socketHandler_1.initializeSocketHandler)(exports.serverSocket);
const getTotalMemoryUsage = () => {
    return (process.memoryUsage().rss / 1000000 +
        process.memoryUsage().heapUsed / 1000000 +
        process.memoryUsage().external / 1000000 +
        process.memoryUsage().arrayBuffers / 1000000);
};
const logMemoryUsage = () => {
    setInterval(() => {
        console.log("MemoryUsage: ", {
            process: `${(process.memoryUsage().rss / 1000000).toFixed(2)}mb`,
            heapTotal: `${(process.memoryUsage().heapTotal / 1000000).toFixed(2)}mb`,
            heapUsed: `${(process.memoryUsage().heapUsed / 1000000).toFixed(2)}mb`,
            arrayBuffers: `${(process.memoryUsage().arrayBuffers / 1000000).toFixed(2)}mb`,
            external: `${(process.memoryUsage().external / 1000000).toFixed(2)}mb`,
            totalMemoryUsage: `${getTotalMemoryUsage().toFixed(2)}mb`,
        });
    }, 30000);
};
const logEventLoopLag = () => {
    setInterval(() => {
        console.log("Event Loop Lag: ", {
            eventLoopLagMs: Math.round(h.mean / 1e6),
            memory: process.memoryUsage().rss / 1024 / 1024,
        });
    }, 5000);
};
const logCpuUsage = () => {
    setInterval(() => {
        const usage = process.cpuUsage(last);
        last = process.cpuUsage();
        const userMs = usage.user / 1000;
        const systemMs = usage.system / 1000;
        console.log("cpu Usage: ", { userMs, systemMs });
    }, 1000);
};
// Cleanup on server shutdown
process.on("SIGTERM", () => {
    //  matchmaker.stop();
    // matchForfeiter.stop();
    // ...existing cleanup code..
});
