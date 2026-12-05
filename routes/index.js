const express = require("express");
const authRoutes = require("./auth");
const exploreRoutes = require("./explore");
const feedRoutes = require("./feed");
const messageRoutes = require("./messages");
const notificationRoutes = require("./notifications");
const profileRoutes = require("./profiles");
const { get } = require("../database");

const router = express.Router();

router.get("/health", async (request, response) => {
  await get("SELECT 1 AS ready");
  response.json({ status: "ok", app: "Connectly" });
});

router.use("/auth", authRoutes);
router.use("/explore", exploreRoutes);
router.use("/messages", messageRoutes);
router.use("/notifications", notificationRoutes);
router.use("/profiles", profileRoutes);
router.use("/", feedRoutes);

module.exports = router;
