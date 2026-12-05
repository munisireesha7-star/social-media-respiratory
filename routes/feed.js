const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const express = require("express");
const multer = require("multer");
const { all, get, run } = require("../database");
const requireAuthentication = require("../middleware/require-authentication").requireAuthentication;
const requireCsrfToken = require("../middleware/require-csrf-token");
const { getImageExtension, removeStoredImage } = require("../utils/image-files");
const { uploadDirectory } = require("../utils/storage-paths");

const router = express.Router();
const maxImageSize = 5 * 1024 * 1024;
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxImageSize,
    files: 1,
    fields: 1,
    fieldSize: 12 * 1024,
    parts: 2
  },
  fileFilter: (request, file, callback) => {
    if (allowedImageTypes.has(file.mimetype)) {
      callback(null, true);
      return;
    }

    const error = new Error("Choose a JPEG, PNG, or WebP image.");
    error.status = 400;
    callback(error);
  }
});

function parsePostImage(request, response, next) {
  imageUpload.single("image")(request, response, (error) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      response.status(status).json({
        error: status === 413 ? "Images must be 5 MB or smaller." : "The uploaded image could not be accepted."
      });
      return;
    }

    if (error.status === 400) {
      response.status(400).json({ error: error.message });
      return;
    }

    next(error);
  });
}

function postQuery(extraCondition = "") {
  return `
    SELECT
      p.id,
      p.body,
      p.image_path AS imagePath,
      p.created_at AS createdAt,
      u.id AS userId,
      u.full_name AS fullName,
      u.username,
      u.profile_image_path AS profileImagePath,
      (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likeCount,
      (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS commentCount
      ${extraCondition}
    FROM posts p
    JOIN users u ON u.id = p.user_id
  `;
}

function parsePageParameter(value, fallback, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= maximum ? parsed : null;
}

function getRequestedPagination(request, response) {
  const page = parsePageParameter(request.query.page, 1, 1000000);
  const limit = parsePageParameter(request.query.limit, 30, 50);
  if (page === null || limit === null || !Number.isSafeInteger((page - 1) * limit)) {
    response.status(400).json({ error: "Choose a valid feed page and page size." });
    return null;
  }
  return { page, limit };
}

async function getFeedPosts(userId, page, limit) {
  return all(
    `${postQuery(", EXISTS (SELECT 1 FROM likes mine WHERE mine.post_id = p.id AND mine.user_id = ?) AS likedByMe")}
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT ? OFFSET ?`,
    [userId, limit + 1, (page - 1) * limit]
  );
}

async function addLatestComments(posts) {
  let latestComments = [];
  if (posts.length > 0) {
    const postIds = posts.map((post) => post.id);
    const placeholders = postIds.map(() => "?").join(", ");
    latestComments = await all(
      `SELECT c.id, c.post_id AS postId, c.user_id AS userId, c.body,
         c.created_at AS createdAt, u.full_name AS fullName, u.username,
         u.profile_image_path AS profileImagePath
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id IN (${placeholders})
         AND c.id IN (
           SELECT recent.id
           FROM comments recent
           WHERE recent.post_id = c.post_id
           ORDER BY recent.created_at DESC, recent.id DESC
           LIMIT 3
         )
       ORDER BY c.post_id, c.created_at, c.id`,
      postIds
    );
  }

  const commentsByPost = new Map();
  for (const comment of latestComments) {
    const postComments = commentsByPost.get(comment.postId) || [];
    postComments.push(comment);
    commentsByPost.set(comment.postId, postComments);
  }
  return posts.map((post) => ({
    ...post,
    latestComments: commentsByPost.get(post.id) || []
  }));
}

function collectTrendingTopics(posts) {
  const counts = new Map();

  for (const post of posts) {
    const tags = post.body.match(/#[a-zA-Z0-9_]{2,30}/g) || [];
    for (const tag of tags) {
      const normalizedTag = tag.toLowerCase();
      counts.set(normalizedTag, (counts.get(normalizedTag) || 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([topic, postCount]) => ({ topic, postCount }))
    .sort((first, second) => second.postCount - first.postCount || first.topic.localeCompare(second.topic))
    .slice(0, 6);
}

router.get(["/posts", "/feed/posts"], requireAuthentication, async (request, response) => {
  const pagination = getRequestedPagination(request, response);
  if (!pagination) return;

  const posts = await getFeedPosts(request.session.userId, pagination.page, pagination.limit);
  const hasMore = posts.length > pagination.limit;
  if (hasMore) posts.pop();
  response.json({
    posts: await addLatestComments(posts),
    pagination: {
      ...pagination,
      hasMore,
      nextPage: hasMore ? pagination.page + 1 : null
    }
  });
});

router.get(["/", "/feed"], requireAuthentication, async (request, response) => {
  const userId = request.session.userId;
  const pagination = getRequestedPagination(request, response);
  if (!pagination) return;
  const { page, limit } = pagination;

  const [user, posts, suggestedUsers, storyUsers, topicPosts] = await Promise.all([
    get(
      "SELECT id, full_name AS fullName, username, profile_image_path AS profileImagePath FROM users WHERE id = ?",
      [userId]
    ),
    getFeedPosts(userId, page, limit),
    all(
      `SELECT u.id, u.full_name AS fullName, u.username,
         u.profile_image_path AS profileImagePath,
         (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS postCount
       FROM users u
       WHERE u.id != ?
       ORDER BY postCount DESC, u.created_at DESC
       LIMIT 5`,
      [userId]
    ),
    all(
      `SELECT u.id, u.full_name AS fullName, u.username,
         u.profile_image_path AS profileImagePath,
         MAX(p.created_at) AS latestPostAt,
         (SELECT p2.id FROM posts p2 WHERE p2.user_id = u.id ORDER BY p2.created_at DESC LIMIT 1) AS postId
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.created_at >= datetime('now', '-7 days') AND u.id != ?
       GROUP BY u.id
       ORDER BY latestPostAt DESC
       LIMIT 10`,
      [userId]
    ),
    all("SELECT body FROM posts ORDER BY created_at DESC LIMIT 500")
  ]);

  if (!user) {
    response.status(401).json({ error: "Please log in to continue." });
    return;
  }

  const hasMorePosts = posts.length > limit;
  if (hasMorePosts) posts.pop();

  const postsWithComments = await addLatestComments(posts);
  const visiblePostIds = new Set(posts.map((post) => post.id));
  response.json({
    user,
    posts: postsWithComments,
    suggestedUsers,
    storyUsers: storyUsers.filter((story) => visiblePostIds.has(story.postId)),
    trendingTopics: collectTrendingTopics(topicPosts),
    popularPosts: [...posts]
      .sort((first, second) =>
        second.likeCount - first.likeCount ||
        second.commentCount - first.commentCount ||
        second.id - first.id
      )
      .slice(0, 4),
    pagination: {
      page,
      limit,
      hasMore: hasMorePosts,
      nextPage: hasMorePosts ? page + 1 : null
    }
  });
});

router.post("/posts", requireAuthentication, requireCsrfToken, parsePostImage, async (request, response) => {
  const formBody = request.body && typeof request.body === "object" ? request.body : {};
  const body = typeof formBody.body === "string" ? formBody.body.trim() : "";

  if (body.length > 3000) {
    response.status(400).json({ error: "Post text must be 3,000 characters or fewer." });
    return;
  }

  if (!body && !request.file) {
    response.status(400).json({ error: "Write something or add an image before posting." });
    return;
  }

  let imagePath = null;
  let imageFilePath = null;

  if (request.file) {
    const extension = getImageExtension(request.file.buffer);
    if (!extension) {
      response.status(400).json({ error: "The image contents are not a supported image format." });
      return;
    }

    const fileName = `${crypto.randomUUID()}${extension}`;
    imagePath = `/uploads/${fileName}`;
    imageFilePath = path.join(uploadDirectory, fileName);
    await fs.mkdir(uploadDirectory, { recursive: true });

    try {
      await fs.writeFile(imageFilePath, request.file.buffer, { flag: "wx" });
    } catch (error) {
      await removeStoredImage(imageFilePath);
      throw error;
    }
  }

  let result;
  try {
    result = await run(
      "INSERT INTO posts (user_id, body, image_path) VALUES (?, ?, ?)",
      [request.session.userId, body, imagePath]
    );
  } catch (error) {
    if (imageFilePath) {
      await removeStoredImage(imageFilePath);
    }

    throw error;
  }

  response.status(201).json({ id: result.lastID });
});

router.put("/posts/:postId/like", requireAuthentication, requireCsrfToken, async (request, response) => {
  const postId = Number(request.params.postId);
  if (!Number.isSafeInteger(postId) || postId < 1) {
    response.status(400).json({ error: "Invalid post." });
    return;
  }

  const result = await run(
    "INSERT OR IGNORE INTO likes (post_id, user_id) SELECT id, ? FROM posts WHERE id = ?",
    [request.session.userId, postId]
  );

  if (result.changes === 0) {
    const post = await get("SELECT id FROM posts WHERE id = ?", [postId]);
    if (!post) {
      response.status(404).json({ error: "Post not found." });
      return;
    }
  }

  const counts = await get("SELECT COUNT(*) AS likeCount FROM likes WHERE post_id = ?", [postId]);
  response.json({ liked: true, likeCount: counts.likeCount });
});

router.delete("/posts/:postId/like", requireAuthentication, requireCsrfToken, async (request, response) => {
  const postId = Number(request.params.postId);
  if (!Number.isSafeInteger(postId) || postId < 1) {
    response.status(400).json({ error: "Invalid post." });
    return;
  }

  const post = await get("SELECT id FROM posts WHERE id = ?", [postId]);
  if (!post) {
    response.status(404).json({ error: "Post not found." });
    return;
  }

  await run("DELETE FROM likes WHERE post_id = ? AND user_id = ?", [postId, request.session.userId]);
  const counts = await get("SELECT COUNT(*) AS likeCount FROM likes WHERE post_id = ?", [postId]);
  response.json({ liked: false, likeCount: counts.likeCount });
});

router.get("/posts/:postId/comments", requireAuthentication, async (request, response) => {
  const postId = Number(request.params.postId);
  if (!Number.isSafeInteger(postId) || postId < 1) {
    response.status(400).json({ error: "Invalid post." });
    return;
  }

  const post = await get("SELECT id FROM posts WHERE id = ?", [postId]);
  if (!post) {
    response.status(404).json({ error: "Post not found." });
    return;
  }

  const hasCursorCreatedAt = request.query.beforeCreatedAt !== undefined;
  const hasCursorId = request.query.beforeId !== undefined;
  const hasCursor = hasCursorCreatedAt || hasCursorId;
  const limit = parsePageParameter(request.query.limit, 20, 50);
  const beforeId = parsePageParameter(request.query.beforeId, 1, Number.MAX_SAFE_INTEGER);
  if (
    limit === null ||
    hasCursorCreatedAt !== hasCursorId ||
    (hasCursor && (
      typeof request.query.beforeCreatedAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(request.query.beforeCreatedAt) ||
      beforeId === null
    ))
  ) {
    response.status(400).json({ error: "Choose a valid comment page." });
    return;
  }

  if (hasCursor) {
    const comments = await all(
      `SELECT c.id, c.post_id AS postId, c.user_id AS userId, c.body, c.created_at AS createdAt,
         u.full_name AS fullName, u.username, u.profile_image_path AS profileImagePath
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ?
         AND (c.created_at < ? OR (c.created_at = ? AND c.id < ?))
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT ?`,
      [postId, request.query.beforeCreatedAt, request.query.beforeCreatedAt, beforeId, limit + 1]
    );
    const hasMore = comments.length > limit;
    if (hasMore) comments.pop();
    const nextCursor = hasMore && comments.length
      ? { createdAt: comments[comments.length - 1].createdAt, id: comments[comments.length - 1].id }
      : null;
    comments.reverse();
    response.json({ comments, pagination: { hasMore, nextCursor } });
    return;
  }

  const comments = await all(
    `SELECT c.id, c.post_id AS postId, c.user_id AS userId, c.body, c.created_at AS createdAt,
       u.full_name AS fullName, u.username, u.profile_image_path AS profileImagePath
     FROM comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.post_id = ?
     ORDER BY c.created_at ASC, c.id ASC`,
    [postId]
  );

  response.json({ comments });
});

router.post("/posts/:postId/comments", requireAuthentication, requireCsrfToken, async (request, response) => {
  const postId = Number(request.params.postId);
  const requestBody = request.body && typeof request.body === "object" ? request.body : {};
  const body = typeof requestBody.body === "string" ? requestBody.body.trim() : "";

  if (!Number.isSafeInteger(postId) || postId < 1) {
    response.status(400).json({ error: "Invalid post." });
    return;
  }

  if (body.length < 1 || body.length > 1000) {
    response.status(400).json({ error: "Comments must be between 1 and 1,000 characters." });
    return;
  }

  const post = await get("SELECT id FROM posts WHERE id = ?", [postId]);
  if (!post) {
    response.status(404).json({ error: "Post not found." });
    return;
  }

  const result = await run(
    "INSERT INTO comments (post_id, user_id, body) VALUES (?, ?, ?)",
    [postId, request.session.userId, body]
  );
  const comment = await get(
    `SELECT c.id, c.post_id AS postId, c.user_id AS userId, c.body, c.created_at AS createdAt,
       u.full_name AS fullName, u.username, u.profile_image_path AS profileImagePath
     FROM comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.id = ?`,
    [result.lastID]
  );
  const count = await get("SELECT COUNT(*) AS commentCount FROM comments WHERE post_id = ?", [postId]);

  response.status(201).json({ comment, commentCount: count.commentCount });
});

router.delete(
  "/posts/:postId/comments/:commentId",
  requireAuthentication,
  requireCsrfToken,
  async (request, response) => {
    const postId = Number(request.params.postId);
    const commentId = Number(request.params.commentId);

    if (
      !Number.isSafeInteger(postId) ||
      postId < 1 ||
      !Number.isSafeInteger(commentId) ||
      commentId < 1
    ) {
      response.status(400).json({ error: "Invalid comment." });
      return;
    }

    const result = await run(
      "DELETE FROM comments WHERE id = ? AND post_id = ? AND user_id = ?",
      [commentId, postId, request.session.userId]
    );

    if (result.changes === 0) {
      response.status(404).json({ error: "Comment not found." });
      return;
    }

    const count = await get("SELECT COUNT(*) AS commentCount FROM comments WHERE post_id = ?", [postId]);
    response.json({ deleted: true, commentCount: count.commentCount });
  }
);

module.exports = router;
