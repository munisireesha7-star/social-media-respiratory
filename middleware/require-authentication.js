function hasAuthenticatedUser(request) {
  return Number.isSafeInteger(request.session.userId) && request.session.userId > 0;
}

function requireAuthentication(request, response, next) {
  response.set("Cache-Control", "no-store");
  if (!hasAuthenticatedUser(request)) {
    response.status(401).json({ error: "Please log in to continue." });
    return;
  }

  next();
}

function requireAuthenticatedPage(request, response, next) {
  response.set("Cache-Control", "no-store");
  if (!hasAuthenticatedUser(request)) {
    response.redirect("/login.html");
    return;
  }

  next();
}

module.exports = { requireAuthenticatedPage, requireAuthentication };
