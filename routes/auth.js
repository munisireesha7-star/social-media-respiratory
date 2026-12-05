const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { get, run } = require("../database");
const requireCsrfToken = require("../middleware/require-csrf-token");

const router = express.Router();
const passwordRounds = 12;
const rememberSessionFor = 30 * 24 * 60 * 60 * 1000;

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (request, response) => {
    response.status(429).json({ error: "Too many attempts. Please try again later." });
  }
});

function getCsrfToken(request) {
  if (!request.session.csrfToken) {
    request.session.csrfToken = crypto.randomBytes(32).toString("hex");
  }

  return request.session.csrfToken;
}

function regenerateSession(request) {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

function saveSession(request) {
  return new Promise((resolve, reject) => {
    request.session.save((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

function destroySession(request) {
  return new Promise((resolve, reject) => {
    request.session.destroy((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

function publicUser(user) {
  return {
    id: user.id,
    fullName: user.full_name,
    username: user.username,
    email: user.email,
    bio: user.bio || "",
    profileImagePath: user.profile_image_path || null,
    coverImagePath: user.cover_image_path || null
  };
}

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validPassword(password) {
  const length = Array.from(password).length;
  return length >= 8 && Buffer.byteLength(password, "utf8") <= 72;
}

router.get("/csrf-token", (request, response) => {
  response.set("Cache-Control", "no-store");
  response.json({ csrfToken: getCsrfToken(request) });
});

router.get("/me", async (request, response) => {
  response.set("Cache-Control", "no-store");
  if (!request.session.userId) {
    response.status(401).json({ error: "Not authenticated." });
    return;
  }

  const user = await get(
    "SELECT id, full_name, username, email, bio, profile_image_path, cover_image_path FROM users WHERE id = ?",
    [request.session.userId]
  );

  if (!user) {
    await destroySession(request);
    response.status(401).json({ error: "Not authenticated." });
    return;
  }

  response.json({ user: publicUser(user), csrfToken: getCsrfToken(request) });
});

router.post("/register", authRateLimit, requireCsrfToken, async (request, response) => {
  const body = request.body && typeof request.body === "object" ? request.body : {};
  const fullName = normalizeText(body.fullName);
  const username = normalizeText(body.username).toLowerCase();
  const email = normalizeText(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";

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

  if (!validEmail(email)) {
    response.status(400).json({ error: "Enter a valid email address." });
    return;
  }

  if (!validPassword(password)) {
    response.status(400).json({ error: "Use a password of at least 8 characters and no more than 72 bytes." });
    return;
  }

  const passwordHash = await bcrypt.hash(password, passwordRounds);
  let result;

  try {
    result = await run(
      "INSERT INTO users (full_name, username, email, password_hash) VALUES (?, ?, ?, ?)",
      [fullName, username, email, passwordHash]
    );
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT") {
      response.status(409).json({ error: "That email or username is already registered." });
      return;
    }

    throw error;
  }

  await regenerateSession(request);
  request.session.userId = result.lastID;
  request.session.csrfToken = crypto.randomBytes(32).toString("hex");
  await saveSession(request);

  response.status(201).json({
    user: {
      id: result.lastID,
      fullName,
      username,
      email,
      bio: "",
      profileImagePath: null,
      coverImagePath: null
    },
    csrfToken: request.session.csrfToken
  });
});

router.post("/login", authRateLimit, requireCsrfToken, async (request, response) => {
  const body = request.body && typeof request.body === "object" ? request.body : {};
  const email = normalizeText(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";

  if (!validEmail(email) || password.length === 0 || Buffer.byteLength(password, "utf8") > 72) {
    response.status(400).json({ error: "Enter a valid email address and password." });
    return;
  }

  const user = await get(
    "SELECT id, full_name, username, email, password_hash, bio, profile_image_path, cover_image_path FROM users WHERE email = ?",
    [email]
  );

  let passwordMatches = false;
  if (user) {
    passwordMatches = await bcrypt.compare(password, user.password_hash);
  } else {
    await bcrypt.hash(password, passwordRounds);
  }

  if (!passwordMatches) {
    response.status(401).json({ error: "Email or password is incorrect." });
    return;
  }

  await regenerateSession(request);
  request.session.userId = user.id;
  request.session.csrfToken = crypto.randomBytes(32).toString("hex");
  request.session.cookie.maxAge = body.rememberMe === true ? rememberSessionFor : null;
  await saveSession(request);

  response.json({ user: publicUser(user), csrfToken: request.session.csrfToken });
});

router.post("/logout", requireCsrfToken, async (request, response) => {
  await destroySession(request);
  response.clearCookie("connectly.sid", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/"
  });
  response.status(204).end();
});

module.exports = router;
