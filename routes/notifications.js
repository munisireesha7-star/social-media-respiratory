const express = require("express");
const { all, get, run } = require("../database");
const requireAuthentication = require("../middleware/require-authentication").requireAuthentication;
const requireCsrfToken = require("../middleware/require-csrf-token");

const router = express.Router();

router.get("/unread-count", requireAuthentication, async (request, response) => {
  const result = await get(
    "SELECT COUNT(*) AS unreadCount FROM notifications WHERE recipient_id = ? AND is_read = 0",
    [request.session.userId]
  );
  response.json({ unreadCount: result.unreadCount });
});

router.get("/", requireAuthentication, async (request, response) => {
  const [notifications, counts] = await Promise.all([
    all(
      `SELECT n.id, n.type, n.post_id AS postId, n.is_read AS isRead, n.created_at AS createdAt,
         actor.id AS actorId, actor.full_name AS actorFullName, actor.username AS actorUsername,
         actor.profile_image_path AS actorProfileImagePath,
         p.body AS postBody
       FROM notifications n
       JOIN users actor ON actor.id = n.actor_id
       LEFT JOIN posts p ON p.id = n.post_id
       WHERE n.recipient_id = ?
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 100`,
      [request.session.userId]
    ),
    get(
      "SELECT COUNT(*) AS unreadCount FROM notifications WHERE recipient_id = ? AND is_read = 0",
      [request.session.userId]
    )
  ]);

  response.json({
    notifications: notifications.map((notification) => ({
      ...notification,
      isRead: Boolean(notification.isRead),
      href: notification.type === "follow" || notification.postId === null
        ? `/profile/${encodeURIComponent(notification.actorUsername)}`
        : `/feed#post-${notification.postId}`
    })),
    unreadCount: counts.unreadCount
  });
});

router.post("/read-all", requireAuthentication, requireCsrfToken, async (request, response) => {
  await run(
    "UPDATE notifications SET is_read = 1 WHERE recipient_id = ? AND is_read = 0",
    [request.session.userId]
  );
  response.json({ unreadCount: 0 });
});

router.post("/:notificationId/read", requireAuthentication, requireCsrfToken, async (request, response) => {
  const notificationId = Number(request.params.notificationId);
  if (!Number.isSafeInteger(notificationId) || notificationId < 1) {
    response.status(400).json({ error: "Invalid notification." });
    return;
  }

  const notification = await get(
    "SELECT id FROM notifications WHERE id = ? AND recipient_id = ?",
    [notificationId, request.session.userId]
  );
  if (!notification) {
    response.status(404).json({ error: "Notification not found." });
    return;
  }

  await run(
    "UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_id = ? AND is_read = 0",
    [notificationId, request.session.userId]
  );
  const unread = await get(
    "SELECT COUNT(*) AS unreadCount FROM notifications WHERE recipient_id = ? AND is_read = 0",
    [request.session.userId]
  );
  response.json({ read: true, unreadCount: unread.unreadCount });
});

module.exports = router;
