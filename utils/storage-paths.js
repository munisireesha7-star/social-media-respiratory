const path = require("path");

const projectDataDirectory = path.join(__dirname, "..", "data");
const projectUploadsDirectory = path.join(__dirname, "..", "uploads");
const configuredDataDirectory =
  typeof process.env.CONNECTLY_DATA_DIR === "string"
    ? process.env.CONNECTLY_DATA_DIR.trim()
    : "";

const dataDirectory = path.resolve(configuredDataDirectory || projectDataDirectory);
const uploadDirectory = path.resolve(
  process.env.CONNECTLY_UPLOADS_DIR ||
    (configuredDataDirectory
      ? path.join(dataDirectory, "uploads")
      : projectUploadsDirectory)
);

module.exports = { dataDirectory, uploadDirectory };
