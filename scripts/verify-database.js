const { closeDatabase, openDatabase, verifyDatabase } = require("../database");

async function main() {
  try {
    await openDatabase();
    const tables = await verifyDatabase();
    console.log(`Verified SQLite tables: ${tables.join(", ")}.`);
  } finally {
    await closeDatabase();
  }
}

main().catch((error) => {
  console.error("SQLite verification failed:", error.message);
  process.exitCode = 1;
});
