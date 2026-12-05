require("dotenv").config();

const fs = require("fs/promises");
const express = require("express");
const path = require("path");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);

const app = express();
const port = Number(process.env.PORT || 3000);
const publicDirectory = path.join(__dirname, "public");
const sessionSecret = process.env.SESSION_SECRET;
const isProduction = process.env.NODE_ENV === "production";

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error("Set SESSION_SECRET to a random value of at least 32 characters in .env.");
}

if (isProduction && !process.env.CONNECTLY_DATA_DIR?.trim()) {
  throw new Error("Set CONNECTLY_DATA_DIR to the Railway persistent volume mount path in production.");
}

if (isProduction) {
  app.set("trust proxy", 1);
}

const { get, openDatabase } = require("./database");
const apiRoutes = require("./routes");
const { dataDirectory, uploadDirectory } = require("./utils/storage-paths");
const {
  requireAuthenticatedPage,
  requireAuthentication
} = require("./middleware/require-authentication");

app.disable("x-powered-by");
app.use((request, response, next) => {
  response.set({
    "Content-Security-Policy": [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join("; "),
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY"
  });
  if (isProduction) {
    response.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: false, limit: "10kb" }));
app.use(
  session({
    name: "connectly.sid",
    secret: sessionSecret,
    store: new SQLiteStore({
      db: "sessions.sqlite",
      dir: dataDirectory,
      table: "sessions",
      ttl: 30 * 24 * 60 * 60
    }),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction
    }
  })
);
app.get("/", (request, response, next) => {
  if (Number.isSafeInteger(request.session.userId)) {
    response.redirect("/feed");
    return;
  }

  next();
});
app.get(["/feed", "/feed.html"], requireAuthenticatedPage, (request, response) => {
  response.sendFile(path.join(publicDirectory, "feed.html"));
});
app.get(["/explore", "/explore.html", "/search"], requireAuthenticatedPage, (request, response) => {
  response.sendFile(path.join(publicDirectory, "explore.html"));
});
app.get(["/notifications", "/notifications.html"], requireAuthenticatedPage, (request, response) => {
  response.sendFile(path.join(publicDirectory, "notifications.html"));
});
app.get(["/messages", "/messages.html"], requireAuthenticatedPage, (request, response) => {
  response.sendFile(path.join(publicDirectory, "messages.html"));
});
app.get("/profile.html", requireAuthenticatedPage, (request, response) => {
  response.redirect("/profile");
});
app.get("/profile", requireAuthenticatedPage, async (request, response) => {
  const user = await get("SELECT username FROM users WHERE id = ?", [request.session.userId]);
  if (!user) {
    response.redirect("/login.html");
    return;
  }

  response.redirect(`/profile/${encodeURIComponent(user.username)}`);
});
app.get("/profile/:username", requireAuthenticatedPage, (request, response) => {
  response.sendFile(path.join(publicDirectory, "profile.html"));
});
app.use("/api", apiRoutes);
app.use("/api", (request, response) => {
  response.status(404).json({ error: "API endpoint not found." });
});
app.get("/uploads/:fileName", requireAuthentication, (request, response, next) => {
  const validFileName =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;
  if (!validFileName.test(request.params.fileName)) {
    response.status(404).end();
    return;
  }

  response.set("X-Content-Type-Options", "nosniff");
  response.set("Cache-Control", "private, no-store");
  response.sendFile(path.join(uploadDirectory, request.params.fileName), (error) => {
    if (error && !response.headersSent) {
      next(error);
    }
  });
});
app.use(express.static(publicDirectory));

app.use((error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    response.status(400).json({ error: "Request body must be valid JSON." });
    return;
  }

  console.error("Request failed:", isProduction ? error.code || error.name : error);
  response.status(500).json({ error: "An unexpected server error occurred." });
});

async function startServer() {
  try {
    await openDatabase();
    await fs.mkdir(uploadDirectory, { recursive: true });

    app.listen(port, "0.0.0.0", () => {
      console.log(`Connectly is listening on port ${port}.`);
    });
  } catch (error) {
    console.error("Could not start Connectly:", error.message);
    process.exitCode = 1;
  }
}

startServer();
