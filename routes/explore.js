const express = require("express");
const { all } = require("../database");
const requireAuthentication = require("../middleware/require-authentication").requireAuthentication;

const router = express.Router();

function escapeLike(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

router.get("/", requireAuthentication, async (request, response) => {
  const viewerId = request.session.userId;
  const [suggestedUsers, popularPosts] = await Promise.all([
    all(
      `SELECT u.id, u.full_name AS fullName, u.username,
         u.profile_image_path AS profileImagePath,
         (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS postCount,
         (SELECT COUNT(*) FROM followers f WHERE f.followed_id = u.id) AS followersCount
       FROM users u
       WHERE u.id != ?
         AND NOT EXISTS (
           SELECT 1 FROM followers mine
           WHERE mine.follower_id = ? AND mine.followed_id = u.id
         )
       ORDER BY postCount DESC, followersCount DESC, u.created_at DESC
       LIMIT 8`,
      [viewerId, viewerId]
    ),
    all(
      `SELECT p.id, p.body, p.image_path AS imagePath, p.created_at AS createdAt,
         u.id AS userId, u.full_name AS fullName, u.username,
         u.profile_image_path AS profileImagePath,
         (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likeCount,
         (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS commentCount
       FROM posts p
       JOIN users u ON u.id = p.user_id
       ORDER BY likeCount DESC, commentCount DESC, p.created_at DESC, p.id DESC
       LIMIT 8`
    )
  ]);

  response.json({ suggestedUsers, popularPosts });
});

router.get("/search", requireAuthentication, async (request, response) => {
  const query = typeof request.query.q === "string" ? request.query.q.trim() : "";
  if (query.length < 1 || query.length > 80) {
    response.status(400).json({ error: "Enter a search term between 1 and 80 characters." });
    return;
  }

  const escapedQuery = escapeLike(query);
  const results = await all(
    `SELECT u.id, u.full_name AS fullName, u.username,
       u.profile_image_path AS profileImagePath,
       (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS postCount,
       (SELECT COUNT(*) FROM followers f WHERE f.followed_id = u.id) AS followersCount,
       EXISTS (
         SELECT 1 FROM followers mine
         WHERE mine.follower_id = ? AND mine.followed_id = u.id
       ) AS isFollowing
     FROM users u
     WHERE u.username LIKE ? ESCAPE char(92)
        OR u.full_name LIKE ? ESCAPE char(92)
     ORDER BY
       CASE WHEN u.username = ? COLLATE NOCASE THEN 0 ELSE 1 END,
       CASE WHEN u.username LIKE ? ESCAPE char(92) THEN 0 ELSE 1 END,
       u.username COLLATE NOCASE
     LIMIT 50`,
    [
      request.session.userId,
      `%${escapedQuery}%`,
      `%${escapedQuery}%`,
      query,
      `${escapedQuery}%`
    ]
  );

  response.json({
    query,
    users: results.map((user) => ({
      ...user,
      isFollowing: Boolean(user.isFollowing),
      isSelf: user.id === request.session.userId
    }))
  });
});

module.exports = router;
