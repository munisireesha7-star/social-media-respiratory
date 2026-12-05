const express = require("express");
const { all, get, run } = require("../database");
const requireAuthentication = require("../middleware/require-authentication").requireAuthentication;
const requireCsrfToken = require("../middleware/require-csrf-token");

const router = express.Router();
const maxMessageLength = 2000;

function escapeLike(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function parseConversationId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function findConversation(conversationId, userId) {
  return get(
    `SELECT id, user_one_id AS userOneId, user_two_id AS userTwoId,
       user_one_last_read_message_id AS userOneLastReadMessageId,
       user_two_last_read_message_id AS userTwoLastReadMessageId
     FROM conversations
     WHERE id = ? AND (user_one_id = ? OR user_two_id = ?)`,
    [conversationId, userId, userId]
  );
}

router.get("/unread-count", requireAuthentication, async (request, response) => {
  const userId = request.session.userId;
  const result = await get(
    `SELECT COUNT(*) AS unreadCount
     FROM messages m
     JOIN conversations c ON c.id = m.conversation_id
     WHERE (c.user_one_id = ? OR c.user_two_id = ?)
       AND m.sender_id != ?
       AND m.id > CASE
         WHEN c.user_one_id = ? THEN c.user_one_last_read_message_id
         ELSE c.user_two_last_read_message_id
       END`,
    [userId, userId, userId, userId]
  );
  response.json({ unreadCount: result.unreadCount });
});

router.get("/users", requireAuthentication, async (request, response) => {
  const query = typeof request.query.q === "string" ? request.query.q.trim() : "";
  if (query.length < 1 || query.length > 80) {
    response.status(400).json({ error: "Enter a search term between 1 and 80 characters." });
    return;
  }

  const escapedQuery = escapeLike(query);
  const users = await all(
    `SELECT id, full_name AS fullName, username, profile_image_path AS profileImagePath
     FROM users
     WHERE id != ?
       AND (username LIKE ? ESCAPE char(92) OR full_name LIKE ? ESCAPE char(92))
     ORDER BY
       CASE WHEN username = ? COLLATE NOCASE THEN 0 ELSE 1 END,
       CASE WHEN username LIKE ? ESCAPE char(92) THEN 0 ELSE 1 END,
       username COLLATE NOCASE
     LIMIT 20`,
    [
      request.session.userId,
      `%${escapedQuery}%`,
      `%${escapedQuery}%`,
      query,
      `${escapedQuery}%`
    ]
  );
  response.json({ users });
});

router.get("/conversations", requireAuthentication, async (request, response) => {
  const userId = request.session.userId;
  const conversations = await all(
    `SELECT c.id,
       other.id AS otherUserId, other.full_name AS otherFullName,
       other.username AS otherUsername, other.profile_image_path AS otherProfileImagePath,
       (SELECT body FROM messages latest
        WHERE latest.conversation_id = c.id
        ORDER BY latest.id DESC LIMIT 1) AS lastMessage,
       (SELECT created_at FROM messages latest
        WHERE latest.conversation_id = c.id
        ORDER BY latest.id DESC LIMIT 1) AS lastMessageAt,
       (SELECT COUNT(*) FROM messages unread
        WHERE unread.conversation_id = c.id
          AND unread.sender_id != ?
          AND unread.id > CASE
            WHEN c.user_one_id = ? THEN c.user_one_last_read_message_id
            ELSE c.user_two_last_read_message_id
          END) AS unreadCount
     FROM conversations c
     JOIN users other ON other.id = CASE
       WHEN c.user_one_id = ? THEN c.user_two_id
       ELSE c.user_one_id
     END
     WHERE c.user_one_id = ? OR c.user_two_id = ?
     ORDER BY c.updated_at DESC, c.id DESC`,
    [userId, userId, userId, userId, userId]
  );
  response.json({ conversations });
});

router.post("/conversations", requireAuthentication, requireCsrfToken, async (request, response) => {
  const body = request.body && typeof request.body === "object" ? request.body : {};
  const otherUserId = Number(body.userId);
  if (!Number.isSafeInteger(otherUserId) || otherUserId < 1) {
    response.status(400).json({ error: "Choose a valid user to message." });
    return;
  }
  if (otherUserId === request.session.userId) {
    response.status(400).json({ error: "You cannot start a conversation with yourself." });
    return;
  }

  const otherUser = await get("SELECT id FROM users WHERE id = ?", [otherUserId]);
  if (!otherUser) {
    response.status(404).json({ error: "User not found." });
    return;
  }

  const userOneId = Math.min(request.session.userId, otherUserId);
  const userTwoId = Math.max(request.session.userId, otherUserId);
  await run(
    "INSERT OR IGNORE INTO conversations (user_one_id, user_two_id) VALUES (?, ?)",
    [userOneId, userTwoId]
  );
  const conversation = await get(
    "SELECT id FROM conversations WHERE user_one_id = ? AND user_two_id = ?",
    [userOneId, userTwoId]
  );
  response.status(200).json({ conversationId: conversation.id });
});

router.get("/conversations/:conversationId/messages", requireAuthentication, async (request, response) => {
  const conversationId = parseConversationId(request.params.conversationId);
  if (!conversationId) {
    response.status(400).json({ error: "Invalid conversation." });
    return;
  }

  const userId = request.session.userId;
  const conversation = await findConversation(conversationId, userId);
  if (!conversation) {
    response.status(404).json({ error: "Conversation not found." });
    return;
  }

  const messages = await all(
    `SELECT m.id, m.sender_id AS senderId, m.body, m.created_at AS createdAt,
       u.full_name AS senderFullName, u.username AS senderUsername,
       u.profile_image_path AS senderProfileImagePath
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     WHERE m.conversation_id = ?
     ORDER BY m.id DESC
     LIMIT 100`,
    [conversationId]
  );

  if (messages.length > 0) {
    const newestMessageId = messages[0].id;
    if (conversation.userOneId === userId) {
      await run(
        `UPDATE conversations
         SET user_one_last_read_message_id = MAX(user_one_last_read_message_id, ?)
         WHERE id = ? AND user_one_id = ?`,
        [newestMessageId, conversationId, userId]
      );
    } else {
      await run(
        `UPDATE conversations
         SET user_two_last_read_message_id = MAX(user_two_last_read_message_id, ?)
         WHERE id = ? AND user_two_id = ?`,
        [newestMessageId, conversationId, userId]
      );
    }
  }

  response.json({ messages: messages.reverse() });
});

router.post(
  "/conversations/:conversationId/messages",
  requireAuthentication,
  requireCsrfToken,
  async (request, response) => {
    const conversationId = parseConversationId(request.params.conversationId);
    if (!conversationId) {
      response.status(400).json({ error: "Invalid conversation." });
      return;
    }

    const body = request.body && typeof request.body.body === "string"
      ? request.body.body.trim()
      : "";
    if (body.length < 1 || body.length > maxMessageLength) {
      response.status(400).json({ error: "Messages must be between 1 and 2,000 characters." });
      return;
    }

    const conversation = await findConversation(conversationId, request.session.userId);
    if (!conversation) {
      response.status(404).json({ error: "Conversation not found." });
      return;
    }

    const result = await run(
      "INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?)",
      [conversationId, request.session.userId, body]
    );
    await run("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [conversationId]);
    const message = await get(
      `SELECT m.id, m.sender_id AS senderId, m.body, m.created_at AS createdAt,
         u.full_name AS senderFullName, u.username AS senderUsername,
         u.profile_image_path AS senderProfileImagePath
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.id = ?`,
      [result.lastID]
    );
    response.status(201).json({ message });
  }
);

module.exports = router;
