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
const profileImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxImageSize,
    files: 2,
    fields: 3,
    fieldSize: 1024,
    parts: 5
  },
  fileFilter: (request, file, callback) => {
    if (allowedImageTypes.has(file.mimetype)) {
      callback(null, true);
      return;
    }

    const error = new Error("Choose JPEG, PNG, or WebP images.");
    error.status = 400;
    callback(error);
  }
});

function parseProfileImages(request, response, next) {
  profileImageUpload.fields([
    { name: "profileImage", maxCount: 1 },
    { name: "coverImage", maxCount: 1 }
  ])(request, response, (error) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      response.status(tooLarge ? 413 : 400).json({
        error: tooLarge
          ? "Profile and cover images must each be 5 MB or smaller."
          : "The uploaded images could not be accepted."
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

function uploadedFile(request, fieldName) {
  return request.files && request.files[fieldName] ? request.files[fieldName][0] : null;
}

function managedUploadPath(imagePath) {
  if (
    typeof imagePath !== "string" ||
    !/^\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i.test(imagePath)
  ) {
    return null;
  }

  return path.join(uploadDirectory, path.basename(imagePath));
}

async function getFollowersCount(userId) {
  const result = await get("SELECT COUNT(*) AS count FROM followers WHERE followed_id = ?", [userId]);
  return result.count;
}

router.get("/:username", requireAuthentication, async (request, response) => {
  const username = request.params.username;
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    response.status(404).json({ error: "Profile not found." });
    return;
  }

  const profile = await get(
    `SELECT u.id, u.full_name AS fullName, u.username, u.bio,
       u.profile_image_path AS profileImagePath, u.cover_image_path AS coverImagePath,
       u.created_at AS joinedAt,
       (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS postCount,
       (SELECT COUNT(*) FROM followers f WHERE f.followed_id = u.id) AS followersCount,
       (SELECT COUNT(*) FROM followers f WHERE f.follower_id = u.id) AS followingCount,
       EXISTS (
         SELECT 1 FROM followers mine
         WHERE mine.follower_id = ? AND mine.followed_id = u.id
       ) AS isFollowing
     FROM users u
     WHERE u.username = ?`,
    [request.session.userId, username]
  );

  if (!profile) {
    response.status(404).json({ error: "Profile not found." });
    return;
  }

  const posts = await all(
    `SELECT p.id, p.body, p.image_path AS imagePath, p.created_at AS createdAt,
       (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likeCount,
       (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS commentCount
     FROM posts p
     WHERE p.user_id = ?
     ORDER BY p.created_at DESC, p.id DESC`,
    [profile.id]
  );

  response.json({
    profile: {
      ...profile,
      isFollowing: Boolean(profile.isFollowing),
      isOwnProfile: profile.id === request.session.userId
    },
    posts
  });
});

router.get("/:username/:listType", requireAuthentication, async (request, response) => {
  const { username, listType } = request.params;
  const listQueries = {
    followers: `SELECT u.id, u.full_name AS fullName, u.username,
         u.profile_image_path AS profileImagePath
       FROM followers f
       JOIN users u ON u.id = f.follower_id
       WHERE f.followed_id = ?
       ORDER BY f.created_at DESC, u.username COLLATE NOCASE`,
    following: `SELECT u.id, u.full_name AS fullName, u.username,
         u.profile_image_path AS profileImagePath
       FROM followers f
       JOIN users u ON u.id = f.followed_id
       WHERE f.follower_id = ?
       ORDER BY f.created_at DESC, u.username COLLATE NOCASE`
  };

  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username) || !["followers", "following"].includes(listType)) {
    response.status(404).json({ error: "Profile list not found." });
    return;
  }

  const profile = await get("SELECT id FROM users WHERE username = ?", [username]);
  if (!profile) {
    response.status(404).json({ error: "Profile not found." });
    return;
  }

  const users = await all(listQueries[listType], [profile.id]);
  response.json({ users });
});

router.put(
  "/me",
  requireAuthentication,
  requireCsrfToken,
  parseProfileImages,
  async (request, response) => {
    const body = request.body && typeof request.body === "object" ? request.body : {};
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const bio = typeof body.bio === "string" ? body.bio.trim() : "";

    if (fullName.length < 2 || fullName.length > 80) {
      response.status(400).json({ error: "Enter a name between 2 and 80 characters." });
      return;
    }

    if (!/^[a-z0-9_]{3,24}$/.test(username)) {
      response.status(400).json({
        error: "Usernames must be 3–24 characters and use only letters, numbers, or underscores."
      });
      return;
    }

    if (bio.length > 160) {
      response.status(400).json({ error: "Your bio must be 160 characters or fewer." });
      return;
    }

    const files = {
      profileImage: uploadedFile(request, "profileImage"),
      coverImage: uploadedFile(request, "coverImage")
    };
    const extensions = {};
    for (const [fieldName, file] of Object.entries(files)) {
      if (!file) continue;
      extensions[fieldName] = getImageExtension(file.buffer);
      if (!extensions[fieldName]) {
        response.status(400).json({ error: "The image contents are not a supported image format." });
        return;
      }
    }

    const existingUser = await get(
      "SELECT profile_image_path AS profileImagePath, cover_image_path AS coverImagePath FROM users WHERE id = ?",
      [request.session.userId]
    );
    if (!existingUser) {
      response.status(401).json({ error: "Please log in to continue." });
      return;
    }

    const storedFiles = {};
    const storedPaths = [];
    try {
      await fs.mkdir(uploadDirectory, { recursive: true });
      for (const [fieldName, file] of Object.entries(files)) {
        if (!file) continue;
        const fileName = `${crypto.randomUUID()}${extensions[fieldName]}`;
        const filePath = path.join(uploadDirectory, fileName);
        storedPaths.push(filePath);
        await fs.writeFile(filePath, file.buffer, { flag: "wx" });
        storedFiles[fieldName] = { imagePath: `/uploads/${fileName}` };
      }
    } catch (error) {
      await Promise.all(storedPaths.map((filePath) => removeStoredImage(filePath)));
      throw error;
    }

    const fields = ["full_name = ?", "username = ?", "bio = ?"];
    const values = [fullName, username, bio];
    if (storedFiles.profileImage) {
      fields.push("profile_image_path = ?");
      values.push(storedFiles.profileImage.imagePath);
    }
    if (storedFiles.coverImage) {
      fields.push("cover_image_path = ?");
      values.push(storedFiles.coverImage.imagePath);
    }
    values.push(request.session.userId);

    try {
      await run(`UPDATE users SET ${fields.join(", ")} WHERE id = ?`, values);
    } catch (error) {
      await Promise.all(storedPaths.map((filePath) => removeStoredImage(filePath)));
      if (error.code === "SQLITE_CONSTRAINT") {
        response.status(409).json({ error: "That username is already taken." });
        return;
      }
      throw error;
    }

    const oldImagePaths = [];
    if (storedFiles.profileImage && existingUser.profileImagePath) {
      oldImagePaths.push(existingUser.profileImagePath);
    }
    if (storedFiles.coverImage && existingUser.coverImagePath) {
      oldImagePaths.push(existingUser.coverImagePath);
    }
    for (const oldImagePath of oldImagePaths) {
      const filePath = managedUploadPath(oldImagePath);
      if (filePath) await removeStoredImage(filePath);
    }

    const updatedUser = await get(
      `SELECT id, full_name AS fullName, username, bio,
         profile_image_path AS profileImagePath, cover_image_path AS coverImagePath
       FROM users WHERE id = ?`,
      [request.session.userId]
    );
    response.json({ user: updatedUser });
  }
);

router.put("/:username/follow", requireAuthentication, requireCsrfToken, async (request, response) => {
  const username = request.params.username;
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    response.status(404).json({ error: "Profile not found." });
    return;
  }

  const target = await get("SELECT id FROM users WHERE username = ?", [username]);
  if (!target) {
    response.status(404).json({ error: "Profile not found." });
    return;
  }
  if (target.id === request.session.userId) {
    response.status(400).json({ error: "You cannot follow yourself." });
    return;
  }

  await run(
    "INSERT OR IGNORE INTO followers (follower_id, followed_id) VALUES (?, ?)",
    [request.session.userId, target.id]
  );
  const followersCount = await getFollowersCount(target.id);
  response.json({ following: true, followersCount });
});

router.delete("/:username/follow", requireAuthentication, requireCsrfToken, async (request, response) => {
  const username = request.params.username;
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    response.status(404).json({ error: "Profile not found." });
    return;
  }

  const target = await get("SELECT id FROM users WHERE username = ?", [username]);
  if (!target) {
    response.status(404).json({ error: "Profile not found." });
    return;
  }
  if (target.id === request.session.userId) {
    response.status(400).json({ error: "You cannot unfollow yourself." });
    return;
  }

  await run("DELETE FROM followers WHERE follower_id = ? AND followed_id = ?", [
    request.session.userId,
    target.id
  ]);
  const followersCount = await getFollowersCount(target.id);
  response.json({ following: false, followersCount });
});

module.exports = router;
