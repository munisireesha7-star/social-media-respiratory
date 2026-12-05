const crypto = require("crypto");

function requireCsrfToken(request, response, next) {
  const expected = request.session.csrfToken;
  const provided = request.get("X-CSRF-Token");

  if (
    typeof expected !== "string" ||
    typeof provided !== "string" ||
    expected.length !== provided.length ||
    !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided))
  ) {
    response.status(403).json({ error: "Your session expired. Refresh the page and try again." });
    return;
  }

  next();
}

module.exports = requireCsrfToken;
