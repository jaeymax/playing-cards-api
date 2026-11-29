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
exports.getRivals = exports.searchUsers = exports.removeFriend = exports.cancelFriendRequest = exports.sendFriendRequest = exports.declineFriendRequest = exports.acceptFriendRequest = exports.getSentFriendRequests = exports.getFriendshipStatus = exports.getFriendRequests = exports.getFriends = void 0;
const db_1 = __importDefault(require("../config/db"));
const users_1 = require("./users");
const notification_1 = require("../services/notification");
const getFriends = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Authenticated user
        const userId = req.user.userId;
        /*
         * A friendship can exist in either direction:
         *
         * requester_id = userId
         * OR
         * addressee_id = userId
         *
         * We use CASE to determine which user is the friend.
         */
        const friends = yield (0, db_1.default) `
      SELECT
        u.id,
        u.username,
        u.image_url as avatar,
        u.rating,
        u.online_status,
        u.last_active,
        u.country_code,
        u.location,
        f.created_at AS friendship_created_at

      FROM friendships f

      JOIN users u
        ON u.id = CASE
          WHEN f.requester_id = ${userId}
            THEN f.addressee_id
          ELSE f.requester_id
        END

      WHERE
        f.status = 'accepted'
        AND (
          f.requester_id = ${userId}
          OR f.addressee_id = ${userId}
        )

      ORDER BY
        u.online_status DESC,
        u.last_active DESC,
        u.username ASC
    `;
        // add a division information to each friend object
        friends.forEach((friend) => {
            friend.division = (0, users_1.getDivisionInfo)(friend.rating).rank;
        });
        return res.status(200).json({
            friends,
            count: friends.length,
        });
    }
    catch (error) {
        console.error("Get friends error:", error);
        return res.status(500).json({
            message: "Failed to retrieve friends",
        });
    }
});
exports.getFriends = getFriends;
const getFriendRequests = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Authenticated user — the person receiving the requests
        const userId = req.user.userId;
        /*
         * Get all pending friend requests where the authenticated
         * user is the addressee.
         *
         * Example:
         *
         * requester_id = 15
         * addressee_id = 27
         * status       = pending
         *
         * If user 27 calls this endpoint, user 15 is returned.
         */
        const requests = yield (0, db_1.default) `
      SELECT
        f.id,

        f.created_at AS requested_at,

        u.id AS user_id,
        u.username,
        u.image_url as avatar,
        u.rating,
        u.online_status,
        u.last_active,
        u.country_code,
        u.location,
        u.is_guest,
        u.is_bot

      FROM friendships f

      INNER JOIN users u
        ON u.id = f.requester_id

      WHERE
        f.addressee_id = ${userId}
        AND f.status = 'pending'

      ORDER BY
        f.created_at DESC
    `;
        return res.status(200).json({
            requests,
            count: requests.length,
        });
    }
    catch (error) {
        console.error("Get friend requests error:", error);
        return res.status(500).json({
            message: "Failed to retrieve friend requests",
        });
    }
});
exports.getFriendRequests = getFriendRequests;
const getFriendshipStatus = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        const { friend_id } = req.params;
        console.log('friend_id', friend_id);
        console.log('request params', req.params);
        if (!friend_id) {
            return res.status(400).json({
                message: "Friend ID is required",
            });
        }
        const friendId = Number(friend_id);
        if (!Number.isInteger(friendId)) {
            return res.status(400).json({
                message: "Invalid friend ID",
            });
        }
        // A user cannot check a friendship with themselves
        if (userId === friendId) {
            return res.status(400).json({
                message: "You cannot check friendship status with yourself",
            });
        }
        // Make sure the other user exists
        const userExists = yield (0, db_1.default) `
      SELECT id
      FROM users
      WHERE id = ${friendId}
      LIMIT 1
    `;
        if (userExists.length === 0) {
            return res.status(404).json({
                message: "User not found",
            });
        }
        /*
         * Check both directions because the relationship may be:
         *
         * userId → friendId
         *
         * OR
         *
         * friendId → userId
         */
        const friendship = yield (0, db_1.default) `
      SELECT
        id,
        requester_id,
        addressee_id,
        status,
        created_at,
        updated_at
      FROM friendships
      WHERE
        (
          requester_id = ${userId}
          AND addressee_id = ${friendId}
        )
        OR
        (
          requester_id = ${friendId}
          AND addressee_id = ${userId}
        )
      LIMIT 1
    `;
        // No relationship exists
        if (friendship.length === 0) {
            return res.status(200).json({
                status: "none",
                direction: null,
                friendship_id: null,
            });
        }
        const relationship = friendship[0];
        /*
         * Determine the direction of a pending request.
         *
         * If the authenticated user is the requester:
         *     outgoing
         *
         * If the authenticated user is the addressee:
         *     incoming
         *
         * For accepted/declined/cancelled relationships,
         * direction isn't relevant.
         */
        let direction = null;
        if (relationship.status === "pending") {
            direction =
                relationship.requester_id == userId ? "outgoing" : "incoming";
        }
        return res.status(200).json({
            status: relationship.status,
            direction,
            friendship_id: relationship.id,
            created_at: relationship.created_at,
            updated_at: relationship.updated_at,
        });
    }
    catch (error) {
        console.error("Get friendship status error:", error);
        return res.status(500).json({
            message: "Failed to retrieve friendship status",
        });
    }
});
exports.getFriendshipStatus = getFriendshipStatus;
const getSentFriendRequests = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Authenticated user — the person who sent the requests
        const userId = req.user.userId;
        /*
         * Get all pending friend requests sent by the
         * authenticated user.
         *
         * Example:
         *
         * requester_id = 15
         * addressee_id = 27
         * status       = pending
         *
         * If user 15 calls this endpoint, user 27 is returned.
         */
        const requests = yield (0, db_1.default) `
      SELECT
        f.id,

        f.created_at AS requested_at,

        u.id AS user_id,
        u.username,
        u.image_url as avatar,
        u.rating,
        u.online_status,
        u.last_active,
        u.country_code,
        u.location,
        u.is_guest,
        u.is_bot

      FROM friendships f

      INNER JOIN users u
        ON u.id = f.addressee_id

      WHERE
        f.requester_id = ${userId}
        AND f.status = 'pending'

      ORDER BY
        f.created_at DESC
    `;
        return res.status(200).json({
            requests,
            count: requests.length,
        });
    }
    catch (error) {
        console.error("Get sent friend requests error:", error);
        return res.status(500).json({
            message: "Failed to retrieve sent friend requests",
        });
    }
});
exports.getSentFriendRequests = getSentFriendRequests;
const sendFriendRequest = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // The authenticated user sending the request
        const requesterId = req.user.userId;
        const requesterName = yield (0, db_1.default) `
      SELECT username
      FROM users
      WHERE id = ${requesterId}
    `;
        // Only the person being requested should come from the body
        const { friend_id } = req.body;
        if (!friend_id) {
            return res.status(400).json({
                message: "Friend ID is required",
            });
        }
        const addresseeId = Number(friend_id);
        if (!Number.isInteger(addresseeId)) {
            return res.status(400).json({
                message: "Invalid friend ID",
            });
        }
        // Prevent adding yourself
        if (requesterId === addresseeId) {
            return res.status(400).json({
                message: "You cannot send a friend request to yourself",
            });
        }
        // Check that the target user exists
        const targetUser = yield (0, db_1.default) `
      SELECT id, username
      FROM users
      WHERE id = ${addresseeId}
      LIMIT 1
    `;
        if (targetUser.length === 0) {
            return res.status(404).json({
                message: "User not found",
            });
        }
        // Check whether a relationship already exists in either direction
        const existingRelationship = yield (0, db_1.default) `
      SELECT
        id,
        requester_id,
        addressee_id,
        status
      FROM friendships
      WHERE
        (
          requester_id = ${requesterId}
          AND addressee_id = ${addresseeId}
        )
        OR
        (
          requester_id = ${addresseeId}
          AND addressee_id = ${requesterId}
        )
      LIMIT 1
    `;
        if (existingRelationship.length > 0) {
            const relationship = existingRelationship[0];
            // Already friends
            if (relationship.status === "accepted") {
                return res.status(409).json({
                    message: "You are already friends with this user",
                });
            }
            // You already sent them a request
            if (relationship.status === "pending" &&
                relationship.requester_id === requesterId) {
                return res.status(409).json({
                    message: "Friend request already sent",
                });
            }
            // They already sent you a request
            if (relationship.status === "pending" &&
                relationship.requester_id === addresseeId) {
                return res.status(409).json({
                    message: "This user has already sent you a friend request",
                    code: "INCOMING_REQUEST_EXISTS",
                });
            }
            // Previous request was declined/cancelled.
            // We can reuse the relationship record instead of creating another one.
            if (relationship.status === "declined" ||
                relationship.status === "cancelled") {
                const updatedRelationship = yield (0, db_1.default) `
          UPDATE friendships
          SET
            requester_id = ${requesterId},
            addressee_id = ${addresseeId},
            status = 'pending',
            responded_at = NULL,
            updated_at = NOW()
          WHERE id = ${relationship.id}
          RETURNING *
        `;
                return res.status(201).json({
                    message: "Friend request sent successfully",
                    friendship: updatedRelationship[0],
                });
            }
        }
        // Create a new friend request
        const newFriendship = yield (0, db_1.default) `
      INSERT INTO friendships (
        requester_id,
        addressee_id,
        status
      )
      VALUES (
        ${requesterId},
        ${addresseeId},
        'pending'
      )
      RETURNING *
    `;
        console.log('requesterName', requesterName);
        const notificationTitle = 'New Friend Request';
        const notificationMessage = `${requesterName[0].username} sent you a friend request`;
        yield (0, notification_1.createNotification)(addresseeId, 'friend', notificationTitle, notificationMessage, 'friend_request', requesterId, newFriendship[0].id);
        yield (0, notification_1.sendNotificationToUser)(addresseeId, notificationTitle, notificationMessage, 'https://www.sparplay.com/friends');
        return res.status(201).json({
            message: "Friend request sent successfully",
            friendship: newFriendship[0],
        });
    }
    catch (error) {
        console.error("Send friend request error:", error);
        // Handles a race condition where two requests are submitted
        // at almost exactly the same time.
        if (error.code === "23505") {
            return res.status(409).json({
                message: "A friendship or friend request already exists",
            });
        }
        return res.status(500).json({
            message: "Failed to send friend request",
        });
    }
});
exports.sendFriendRequest = sendFriendRequest;
const acceptFriendRequest = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Authenticated user — the person accepting the request
        const userId = req.user.userId;
        // ID of the friendship/request record
        const { friendship_id } = req.body;
        if (!friendship_id) {
            return res.status(400).json({
                message: "Friendship ID is required",
            });
        }
        const friendshipId = Number(friendship_id);
        if (!Number.isInteger(friendshipId)) {
            return res.status(400).json({
                message: "Invalid friendship ID",
            });
        }
        /*
         * Only the addressee can accept the request.
         *
         * Example:
         *
         * requester_id = 15
         * addressee_id = 27
         * status       = pending
         *
         * Only user 27 can accept it.
         */
        const updatedFriendship = yield (0, db_1.default) `
      UPDATE friendships
      SET
        status = 'accepted',
        responded_at = NOW(),
        updated_at = NOW()
      WHERE
        id = ${friendshipId}
        AND addressee_id = ${userId}
        AND status = 'pending'
      RETURNING *
    `;
        console.log('updated friendship', updatedFriendship);
        // No matching pending request
        if (updatedFriendship.length === 0) {
            // Check whether the friendship exists to provide a better response
            const existingFriendship = yield (0, db_1.default) `
        SELECT
          id,
          requester_id,
          addressee_id,
          status
        FROM friendships
        WHERE id = ${friendshipId}
        LIMIT 1
      `;
            if (existingFriendship.length === 0) {
                return res.status(404).json({
                    message: "Friend request not found",
                });
            }
            const friendship = existingFriendship[0];
            // Someone other than the recipient tried to accept it
            if (Number(friendship.addressee_id) !== userId) {
                console.log('addresee_id: ', friendship.addressee_id, 'user_id: ', userId);
                return res.status(403).json({
                    message: "You are not authorized to accept this friend request",
                });
            }
            // Request was already accepted
            if (friendship.status === "accepted") {
                return res.status(409).json({
                    message: "You are already friends with this user",
                });
            }
            // Request was declined
            if (friendship.status === "declined") {
                return res.status(409).json({
                    message: "This friend request has already been declined",
                });
            }
            // Request was cancelled
            if (friendship.status === "cancelled") {
                return res.status(409).json({
                    message: "This friend request has been cancelled",
                });
            }
            return res.status(409).json({
                message: "Friend request cannot be accepted",
            });
        }
        const addresseeName = yield (0, db_1.default) `SELECT username from users WHERE id = ${updatedFriendship[0].addressee_id}`;
        const friendship = updatedFriendship[0];
        const notificationTitle = 'Friend Request Accepted';
        const notificationMessage = `${addresseeName[0].username} accepted your friend request`;
        yield (0, notification_1.createNotification)(updatedFriendship[0].requester_id, 'friend', notificationTitle, notificationMessage, 'friend_request_accepted', userId, updatedFriendship[0].id);
        yield (0, notification_1.sendNotificationToUser)(updatedFriendship[0].requester_id, notificationTitle, notificationMessage, 'https://www.sparplay.com/friends');
        return res.status(200).json({
            message: "Friend request accepted successfully",
            friendship,
        });
    }
    catch (error) {
        console.error("Accept friend request error:", error);
        return res.status(500).json({
            message: "Failed to accept friend request",
        });
    }
});
exports.acceptFriendRequest = acceptFriendRequest;
const declineFriendRequest = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Authenticated user — the person receiving the request
        const userId = req.user.userId;
        // ID of the friendship/request record
        const { friendship_id } = req.body;
        if (!friendship_id) {
            return res.status(400).json({
                message: "Friendship ID is required",
            });
        }
        const friendshipId = Number(friendship_id);
        if (!Number.isInteger(friendshipId)) {
            return res.status(400).json({
                message: "Invalid friendship ID",
            });
        }
        /*
         * Only the addressee can decline the request.
         *
         * Example:
         *
         * requester_id = 15
         * addressee_id = 27
         * status       = pending
         *
         * Only user 27 can decline it.
         */
        const updatedFriendship = yield (0, db_1.default) `
      UPDATE friendships
      SET
        status = 'declined',
        responded_at = NOW(),
        updated_at = NOW()
      WHERE
        id = ${friendshipId}
        AND addressee_id = ${userId}
        AND status = 'pending'
      RETURNING *
    `;
        // No matching pending request
        if (updatedFriendship.length === 0) {
            // Check whether the friendship/request exists
            const existingFriendship = yield (0, db_1.default) `
        SELECT
          id,
          requester_id,
          addressee_id,
          status
        FROM friendships
        WHERE id = ${friendshipId}
        LIMIT 1
      `;
            // Request doesn't exist
            if (existingFriendship.length === 0) {
                return res.status(404).json({
                    message: "Friend request not found",
                });
            }
            const friendship = existingFriendship[0];
            // Someone other than the recipient tried to decline it
            if (Number(friendship.addressee_id) !== userId) {
                return res.status(403).json({
                    message: "You are not authorized to decline this friend request",
                });
            }
            // Already accepted
            if (friendship.status === "accepted") {
                return res.status(409).json({
                    message: "You are already friends with this user",
                });
            }
            // Already declined
            if (friendship.status === "declined") {
                return res.status(409).json({
                    message: "This friend request has already been declined",
                });
            }
            // Request was cancelled by the sender
            if (friendship.status === "cancelled") {
                return res.status(409).json({
                    message: "This friend request has been cancelled",
                });
            }
            return res.status(409).json({
                message: "Friend request cannot be declined",
            });
        }
        const friendship = updatedFriendship[0];
        return res.status(200).json({
            message: "Friend request declined successfully",
            friendship,
        });
    }
    catch (error) {
        console.error("Decline friend request error:", error);
        return res.status(500).json({
            message: "Failed to decline friend request",
        });
    }
});
exports.declineFriendRequest = declineFriendRequest;
const cancelFriendRequest = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Authenticated user — the person who sent the request
        const userId = req.user.userId;
        // ID of the friendship/request record
        const { friendship_id } = req.body;
        if (!friendship_id) {
            return res.status(400).json({
                message: "Friendship ID is required",
            });
        }
        const friendshipId = Number(friendship_id);
        if (!Number.isInteger(friendshipId)) {
            return res.status(400).json({
                message: "Invalid friendship ID",
            });
        }
        /*
         * Only the requester can cancel the request.
         *
         * Example:
         *
         * requester_id = 15
         * addressee_id = 27
         * status = pending
         *
         * Only user 15 can cancel it.
         */
        const updatedFriendship = yield (0, db_1.default) `
      UPDATE friendships
      SET
        status = 'cancelled',
        responded_at = NOW(),
        updated_at = NOW()
      WHERE
        id = ${friendshipId}
        AND requester_id = ${userId}
        AND status = 'pending'
      RETURNING *
    `;
        // No matching pending request
        if (updatedFriendship.length === 0) {
            // Check whether the friendship/request exists
            const existingFriendship = yield (0, db_1.default) `
        SELECT
          id,
          requester_id,
          addressee_id,
          status
        FROM friendships
        WHERE id = ${friendshipId}
        LIMIT 1
      `;
            // Request doesn't exist
            if (existingFriendship.length === 0) {
                return res.status(404).json({
                    message: "Friend request not found",
                });
            }
            const friendship = existingFriendship[0];
            // Someone other than the requester tried to cancel it
            if (friendship.requester_id !== userId) {
                return res.status(403).json({
                    message: "You are not authorized to cancel this friend request",
                });
            }
            // Already accepted
            if (friendship.status === "accepted") {
                return res.status(409).json({
                    message: "This request has already been accepted",
                });
            }
            // Already declined
            if (friendship.status === "declined") {
                return res.status(409).json({
                    message: "This friend request has already been declined",
                });
            }
            // Already cancelled
            if (friendship.status === "cancelled") {
                return res.status(409).json({
                    message: "This friend request has already been cancelled",
                });
            }
            return res.status(409).json({
                message: "Friend request cannot be cancelled",
            });
        }
        const friendship = updatedFriendship[0];
        return res.status(200).json({
            message: "Friend request cancelled successfully",
            friendship,
        });
    }
    catch (error) {
        console.error("Cancel friend request error:", error);
        return res.status(500).json({
            message: "Failed to cancel friend request",
        });
    }
});
exports.cancelFriendRequest = cancelFriendRequest;
const removeFriend = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Authenticated user
        const userId = req.user.userId;
        // The friend being removed
        const { friend_id } = req.body;
        if (!friend_id) {
            return res.status(400).json({
                message: "Friend ID is required",
            });
        }
        const friendId = Number(friend_id);
        if (!Number.isInteger(friendId)) {
            return res.status(400).json({
                message: "Invalid friend ID",
            });
        }
        // Prevent removing yourself
        if (userId === friendId) {
            return res.status(400).json({
                message: "You cannot remove yourself as a friend",
            });
        }
        /*
         * Find and remove the accepted friendship.
         *
         * The relationship could have been created in either direction:
         *
         * requester_id = userId
         * addressee_id = friendId
         *
         * OR
         *
         * requester_id = friendId
         * addressee_id = userId
         *
         * Therefore we check both directions.
         */
        const removedFriendship = yield (0, db_1.default) `
      DELETE FROM friendships
      WHERE
        status = 'accepted'
        AND (
          (
            requester_id = ${userId}
            AND addressee_id = ${friendId}
          )
          OR
          (
            requester_id = ${friendId}
            AND addressee_id = ${userId}
          )
        )
      RETURNING *
    `;
        // No accepted friendship was found
        if (removedFriendship.length === 0) {
            return res.status(404).json({
                message: "You are not friends with this user",
            });
        }
        return res.status(200).json({
            message: "Friend removed successfully",
            friendship: removedFriendship[0],
        });
    }
    catch (error) {
        console.error("Remove friend error:", error);
        return res.status(500).json({
            message: "Failed to remove friend",
        });
    }
});
exports.removeFriend = removeFriend;
const searchUsers = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const userId = req.user.userId;
        const search = String(req.query.search || "").trim();
        const page = Math.max(Number(req.query.page) || 1, 1);
        const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
        const offset = (page - 1) * limit;
        if (!search) {
            return res.status(400).json({
                message: "Search term is required",
            });
        }
        /*
         * Search users by username.
         *
         * ILIKE makes the search case-insensitive.
         *
         * Example:
         *
         * "kof" will find:
         *     Kofi
         *     Kofi123
         *     kingkofi
         */
        const users = yield (0, db_1.default) `
      SELECT
        u.id,
        u.username,
        u.image_url,
        u.rating,
        u.online_status,
        u.last_active,
        u.country_code,
        u.location,
        u.is_guest,
        u.is_bot,

        CASE
          WHEN f.status IS NULL THEN 'none'
          ELSE f.status
        END AS friendship_status,

        CASE
          WHEN f.status = 'pending'
               AND f.requester_id = ${userId}
            THEN 'outgoing'

          WHEN f.status = 'pending'
               AND f.addressee_id = ${userId}
            THEN 'incoming'

          ELSE NULL
        END AS friendship_direction,

        f.id AS friendship_id

      FROM users u

      /*
       * Find a relationship between the current user
       * and each search result.
       */
      LEFT JOIN friendships f
        ON (
          (
            f.requester_id = ${userId}
            AND f.addressee_id = u.id
          )
          OR
          (
            f.requester_id = u.id
            AND f.addressee_id = ${userId}
          )
        )

      WHERE
        u.id <> ${userId}

        AND u.username ILIKE ${"%" + search + "%"}

      ORDER BY
        CASE
          WHEN LOWER(u.username) = LOWER(${search})
            THEN 0

          WHEN LOWER(u.username) LIKE LOWER(${search + "%"})
            THEN 1

          ELSE 2
        END,

        u.online_status DESC,
        u.rating DESC,
        u.username ASC

      LIMIT ${limit}
      OFFSET ${offset}
    `;
        /*
         * Get total number of matching users.
         * This is useful for pagination.
         */
        const totalResult = yield (0, db_1.default) `
      SELECT COUNT(*)::INTEGER AS total
      FROM users
      WHERE
        id <> ${userId}
        AND username ILIKE ${"%" + search + "%"}
    `;
        const total = ((_a = totalResult[0]) === null || _a === void 0 ? void 0 : _a.total) || 0;
        return res.status(200).json({
            users,
            pagination: {
                page,
                limit,
                total,
                total_pages: Math.ceil(total / limit),
            },
        });
    }
    catch (error) {
        console.error("Search users error:", error);
        return res.status(500).json({
            message: "Failed to search users",
        });
    }
});
exports.searchUsers = searchUsers;
const getRivals = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        const rivals = yield (0, db_1.default) `
      SELECT
        r.id,
        r.player_1_id,
        r.player_2_id,
        r.player_1_wins,
        r.player_2_wins,
        r.total_matches,
        r.last_match_at,

        u.id AS rival_id,
        u.username,
        u.image_url,

        CASE
          WHEN r.player_1_id = ${userId}
            THEN r.player_1_wins
          ELSE r.player_2_wins
        END AS user_wins,

        CASE
          WHEN r.player_1_id = ${userId}
            THEN r.player_2_wins
          ELSE r.player_1_wins
        END AS rival_wins

      FROM rivals r

      JOIN users u
        ON u.id = CASE
          WHEN r.player_1_id = ${userId}
            THEN r.player_2_id
          ELSE r.player_1_id
        END

      WHERE
        (r.player_1_id = ${userId}
          OR r.player_2_id = ${userId})
        AND r.total_matches >= 3

      ORDER BY r.last_match_at DESC;
    `;
        return res.status(200).json({
            rivals,
        });
    }
    catch (error) {
        console.error("Error fetching rivals:", error);
        return res.status(500).json({
            message: "Failed to fetch rivals",
        });
    }
});
exports.getRivals = getRivals;
