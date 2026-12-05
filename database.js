const fs = require("fs");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();
const { dataDirectory } = require("./utils/storage-paths");

const databasePath = path.join(dataDirectory, "connectly.sqlite");
let database;

fs.mkdirSync(dataDirectory, { recursive: true });

const requiredTables = [
  "users",
  "posts",
  "comments",
  "likes",
  "followers",
  "notifications",
  "messages"
];

function run(sql, parameters = []) {
  return new Promise((resolve, reject) => {
    database.run(sql, parameters, function (error) {
      if (error) {
        reject(error);
        return;
      }

      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, parameters = []) {
  return new Promise((resolve, reject) => {
    database.get(sql, parameters, (error, row) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(row);
    });
  });
}

function all(sql, parameters = []) {
  return new Promise((resolve, reject) => {
    database.all(sql, parameters, (error, rows) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(rows);
    });
  });
}

async function migrateLegacyTable(oldName, newName, columns) {
  const oldTable = await get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [oldName]);
  if (!oldTable) {
    return;
  }

  const newTable = await get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [newName]);
  if (!newTable) {
    await run(`ALTER TABLE ${oldName} RENAME TO ${newName}`);
    return;
  }

  await run(
    `INSERT OR IGNORE INTO ${newName} (${columns}) SELECT ${columns} FROM ${oldName}`
  );
  await run(`DROP TABLE ${oldName}`);
}

async function migrateLegacyTables() {
  await run("BEGIN IMMEDIATE");
  try {
    await migrateLegacyTable("post_likes", "likes", "post_id, user_id, created_at");
    await migrateLegacyTable("post_comments", "comments", "id, post_id, user_id, body, created_at");
    await migrateLegacyTable("user_follows", "followers", "follower_id, followed_id, created_at");
    await run("COMMIT");
  } catch (error) {
    await run("ROLLBACK");
    throw error;
  }
}

function quoteIdentifier(identifier) {
  return `"${identifier.replace(/"/g, '""')}"`;
}

async function hasUniqueIndex(tableName, expectedColumns) {
  const indexes = await all(`PRAGMA index_list(${quoteIdentifier(tableName)})`);
  for (const index of indexes) {
    if (!index.unique) {
      continue;
    }

    const columns = await all(`PRAGMA index_info(${quoteIdentifier(index.name)})`);
    if (columns.map((column) => column.name).join(",") === expectedColumns.join(",")) {
      return true;
    }
  }

  return false;
}

async function verifyDatabase() {
  const tables = await all("SELECT name FROM sqlite_master WHERE type = 'table'");
  const tableNames = new Set(tables.map((table) => table.name));
  const missingTables = requiredTables.filter((table) => !tableNames.has(table));
  if (missingTables.length > 0) {
    throw new Error(`Missing required SQLite tables: ${missingTables.join(", ")}.`);
  }

  const foreignKeysEnabled = await get("PRAGMA foreign_keys");
  if (!foreignKeysEnabled || foreignKeysEnabled.foreign_keys !== 1) {
    throw new Error("SQLite foreign key enforcement is disabled.");
  }

  const uniqueConstraints = [
    ["users", ["username"]],
    ["users", ["email"]]
  ];
  for (const [tableName, columns] of uniqueConstraints) {
    if (!(await hasUniqueIndex(tableName, columns))) {
      throw new Error(`Missing unique constraint on ${tableName}.${columns.join(", ")}.`);
    }
  }

  const primaryKeyConstraints = [
    ["users", ["id"]],
    ["posts", ["id"]],
    ["comments", ["id"]],
    ["likes", ["post_id", "user_id"]],
    ["followers", ["follower_id", "followed_id"]],
    ["notifications", ["id"]],
    ["conversations", ["id"]],
    ["messages", ["id"]]
  ];
  for (const [tableName, expectedColumns] of primaryKeyConstraints) {
    const columns = await all(`PRAGMA table_info(${quoteIdentifier(tableName)})`);
    const primaryKey = columns
      .filter((column) => column.pk > 0)
      .sort((first, second) => first.pk - second.pk)
      .map((column) => column.name);
    if (primaryKey.join(",") !== expectedColumns.join(",")) {
      throw new Error(`Missing primary key on ${tableName} (${expectedColumns.join(", ")}).`);
    }
  }

  const foreignKeyRequirements = {
    posts: [["user_id", "users", "id", "CASCADE"]],
    comments: [["post_id", "posts", "id", "CASCADE"], ["user_id", "users", "id", "CASCADE"]],
    likes: [["post_id", "posts", "id", "CASCADE"], ["user_id", "users", "id", "CASCADE"]],
    followers: [["follower_id", "users", "id", "CASCADE"], ["followed_id", "users", "id", "CASCADE"]],
    notifications: [
      ["recipient_id", "users", "id", "CASCADE"],
      ["actor_id", "users", "id", "CASCADE"],
      ["post_id", "posts", "id", "SET NULL"]
    ],
    conversations: [
      ["user_one_id", "users", "id", "CASCADE"],
      ["user_two_id", "users", "id", "CASCADE"]
    ],
    messages: [
      ["conversation_id", "conversations", "id", "CASCADE"],
      ["sender_id", "users", "id", "CASCADE"]
    ]
  };
  for (const [tableName, expectedKeys] of Object.entries(foreignKeyRequirements)) {
    const foreignKeys = await all(`PRAGMA foreign_key_list(${quoteIdentifier(tableName)})`);
    for (const [column, referencedTable, referencedColumn, onDelete] of expectedKeys) {
      const exists = foreignKeys.some((foreignKey) =>
        foreignKey.from === column &&
        foreignKey.table === referencedTable &&
        foreignKey.to === referencedColumn &&
        foreignKey.on_delete.toUpperCase() === onDelete
      );
      if (!exists) {
        throw new Error(`Missing foreign key on ${tableName}.${column}.`);
      }
    }
  }

  const brokenReferences = await all("PRAGMA foreign_key_check");
  if (brokenReferences.length > 0) {
    throw new Error("SQLite contains rows with invalid foreign key references.");
  }

  return requiredTables;
}

async function openDatabase() {
  if (database) {
    return database;
  }

  database = await new Promise((resolve, reject) => {
    const connection = new sqlite3.Database(
      databasePath,
      sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE,
      (error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(connection);
      }
    );
  });

  await run("PRAGMA foreign_keys = ON");
  await migrateLegacyTables();

  await new Promise((resolve, reject) => {
    database.exec(
      `PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        username TEXT NOT NULL COLLATE NOCASE UNIQUE,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE,
        password_hash TEXT NOT NULL,
        bio TEXT NOT NULL DEFAULT '',
        profile_image_path TEXT,
        cover_image_path TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body TEXT NOT NULL DEFAULT '',
        image_path TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS likes (
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (post_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS followers (
        follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        followed_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (follower_id, followed_id),
        CHECK (follower_id != followed_id)
      );
      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('like', 'comment', 'follow')),
        post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
        is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_one_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_two_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_one_last_read_message_id INTEGER NOT NULL DEFAULT 0,
        user_two_last_read_message_id INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (user_one_id, user_two_id),
        CHECK (user_one_id < user_two_id)
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TRIGGER IF NOT EXISTS notify_post_like
      AFTER INSERT ON likes
      WHEN NEW.user_id != (SELECT user_id FROM posts WHERE id = NEW.post_id)
      BEGIN
        INSERT INTO notifications (recipient_id, actor_id, type, post_id)
        SELECT user_id, NEW.user_id, 'like', NEW.post_id FROM posts WHERE id = NEW.post_id;
      END;
      CREATE TRIGGER IF NOT EXISTS notify_post_comment
      AFTER INSERT ON comments
      WHEN NEW.user_id != (SELECT user_id FROM posts WHERE id = NEW.post_id)
      BEGIN
        INSERT INTO notifications (recipient_id, actor_id, type, post_id)
        SELECT user_id, NEW.user_id, 'comment', NEW.post_id FROM posts WHERE id = NEW.post_id;
      END;
      CREATE TRIGGER IF NOT EXISTS notify_user_follow
      AFTER INSERT ON followers
      BEGIN
        INSERT INTO notifications (recipient_id, actor_id, type)
        VALUES (NEW.followed_id, NEW.follower_id, 'follow');
      END;
      CREATE INDEX IF NOT EXISTS posts_created_at_idx ON posts(created_at DESC);
      CREATE INDEX IF NOT EXISTS posts_user_id_idx ON posts(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS comments_post_id_idx ON comments(post_id, created_at);
      CREATE INDEX IF NOT EXISTS followers_followed_id_idx ON followers(followed_id, follower_id);
      CREATE INDEX IF NOT EXISTS notifications_recipient_created_idx ON notifications(recipient_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS notifications_recipient_unread_idx ON notifications(recipient_id, is_read, created_at DESC);
      CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id, id DESC);`,
      (error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      }
    );
  });

  const userColumns = await all("PRAGMA table_info(users)");
  const existingColumns = new Set(userColumns.map((column) => column.name));
  if (!existingColumns.has("bio")) {
    await run("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''");
  }
  if (!existingColumns.has("profile_image_path")) {
    await run("ALTER TABLE users ADD COLUMN profile_image_path TEXT");
  }
  if (!existingColumns.has("cover_image_path")) {
    await run("ALTER TABLE users ADD COLUMN cover_image_path TEXT");
  }

  await verifyDatabase();

  console.log("Connected to the Connectly SQLite database.");
  return database;
}

async function closeDatabase() {
  if (!database) {
    return;
  }

  const connection = database;
  database = undefined;
  await new Promise((resolve, reject) => {
    connection.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

module.exports = { all, closeDatabase, dataDirectory, get, openDatabase, run, verifyDatabase };
