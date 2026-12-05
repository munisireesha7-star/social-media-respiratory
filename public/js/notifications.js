const notificationsList = document.querySelector("[data-notifications-list]");
const notificationsStatus = document.querySelector("[data-notifications-status]");
const markAllReadButton = document.querySelector("[data-mark-all-read]");
let csrfToken = "";
let notifications = [];
let currentUser = null;

document.querySelectorAll("[data-current-year]").forEach((element) => {
  element.textContent = new Date().getFullYear();
});

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function makeAvatar(user) {
  const initials = (user.fullName || user.username || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  const tone = Array.from(user.username || user.fullName || "connectly").reduce(
    (total, character) => total + character.charCodeAt(0),
    0
  ) % 5;
  const avatar = makeElement("span", `avatar avatar-tone-${tone}`);
  avatar.setAttribute("aria-hidden", "true");
  if (user.profileImagePath) {
    const image = document.createElement("img");
    image.className = "avatar-photo";
    image.src = user.profileImagePath;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    avatar.append(image);
  } else {
    avatar.textContent = initials;
  }
  return avatar;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const result = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "Something went wrong. Please try again.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function setStatus(message, isError = false) {
  notificationsStatus.textContent = message;
  notificationsStatus.classList.toggle("is-error", isError);
}

function formatNotificationTime(value) {
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return { label: value, iso: "" };
  return {
    label: new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    }).format(date),
    iso: date.toISOString()
  };
}

function notificationMessage(notification) {
  const actor = `@${notification.actorUsername}`;
  if (notification.type === "like") return `${actor} liked your post.`;
  if (notification.type === "comment") return `${actor} commented on your post.`;
  return `${actor} started following you.`;
}

function updateUnreadIndicator(count) {
  document.querySelectorAll("[data-notification-count]").forEach((indicator) => {
    indicator.textContent = count > 99 ? "99+" : String(count);
    indicator.hidden = count === 0;
    indicator.parentElement.setAttribute(
      "aria-label",
      count === 0 ? "Notifications" : `Notifications, ${count} unread`
    );
  });
  window.dispatchEvent(new CustomEvent("connectly:unread-updated"));
}

async function markNotificationRead(notification) {
  if (notification.isRead) return;
  const result = await requestJson(`/api/notifications/${notification.id}/read`, {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken }
  });
  notification.isRead = true;
  updateUnreadIndicator(result.unreadCount);
  renderNotifications();
}

function renderNotifications() {
  notificationsList.replaceChildren();
  const unreadCount = notifications.filter((notification) => !notification.isRead).length;
  markAllReadButton.disabled = unreadCount === 0;
  updateUnreadIndicator(unreadCount);

  if (notifications.length === 0) {
    const empty = makeElement("div", "notifications-empty");
    empty.append(
      makeElement("span", "notifications-empty-icon", "✿"),
      makeElement("h2", "", "You’re all caught up."),
      makeElement("p", "", "When someone likes your post, leaves a comment, or follows you, you’ll find it here.")
    );
    notificationsList.append(empty);
    return;
  }

  for (const notification of notifications) {
    const row = makeElement("article", `notification-row${notification.isRead ? "" : " is-unread"}`);
    const link = document.createElement("a");
    link.className = "notification-link";
    link.href = notification.href;
    link.append(makeAvatar({
      fullName: notification.actorFullName,
      username: notification.actorUsername,
      profileImagePath: notification.actorProfileImagePath
    }));

    const copy = makeElement("span", "notification-copy");
    copy.append(makeElement("span", "notification-message", notificationMessage(notification)));
    if ((notification.type === "like" || notification.type === "comment") && notification.postBody) {
      const excerpt = notification.postBody.length > 100
        ? `${notification.postBody.slice(0, 100)}…`
        : notification.postBody;
      copy.append(makeElement("span", "notification-excerpt", `“${excerpt}”`));
    }

    const time = document.createElement("time");
    time.className = "notification-time";
    const formattedTime = formatNotificationTime(notification.createdAt);
    if (formattedTime.iso) time.dateTime = formattedTime.iso;
    time.textContent = formattedTime.label;
    copy.append(time);
    link.append(copy);
    link.addEventListener("click", async (event) => {
      if (notification.isRead) return;
      event.preventDefault();
      try {
        await markNotificationRead(notification);
        window.location.assign(notification.href);
      } catch (error) {
        setStatus(error.message, true);
      }
    });
    row.append(link);

    if (!notification.isRead) {
      const markReadButton = makeElement("button", "notification-mark-read", "Mark read");
      markReadButton.type = "button";
      markReadButton.addEventListener("click", async () => {
        markReadButton.disabled = true;
        try {
          await markNotificationRead(notification);
          setStatus("Notification marked as read.");
        } catch (error) {
          setStatus(error.message, true);
          markReadButton.disabled = false;
        }
      });
      row.append(markReadButton);
    } else {
      row.append(makeElement("span", "notification-read-label", "Read"));
    }

    notificationsList.append(row);
  }
}

async function loadNotifications(showLoading = false) {
  if (showLoading) {
    notificationsList.replaceChildren(makeElement("p", "notifications-loading", "Gathering your updates…"));
  }
  try {
    const result = await requestJson("/api/notifications");
    notifications = result.notifications;
    renderNotifications();
    setStatus("");
  } catch (error) {
    if (error.status === 401) {
      window.location.assign("/login.html");
      return;
    }
    setStatus(error.message, true);
    if (showLoading) {
      notificationsList.replaceChildren(makeElement("p", "notifications-load-error", "Could not load notifications. Please try again."));
    }
  }
}

markAllReadButton.addEventListener("click", async () => {
  markAllReadButton.disabled = true;
  try {
    const result = await requestJson("/api/notifications/read-all", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken }
    });
    notifications.forEach((notification) => {
      notification.isRead = true;
    });
    renderNotifications();
    updateUnreadIndicator(result.unreadCount);
    setStatus("All notifications marked as read.");
  } catch (error) {
    setStatus(error.message, true);
    markAllReadButton.disabled = false;
  }
});

document.querySelector("[data-logout]").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const confirmed = await window.connectlyUI.confirm({
    title: "Log out of Connectly?",
    message: "You can sign back in whenever you’re ready.",
    confirmLabel: "Log out"
  });
  if (!confirmed) return;

  button.disabled = true;
  try {
    await requestJson("/api/auth/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken }
    });
    window.location.assign("/login.html");
  } catch (error) {
    button.disabled = false;
    setStatus(error.message, true);
  }
});

async function initializeNotifications() {
  try {
    const session = await requestJson("/api/auth/me");
    csrfToken = session.csrfToken;
    currentUser = session.user;
    document.querySelectorAll("[data-my-profile]").forEach((link) => {
      link.href = `/profile/${encodeURIComponent(currentUser.username)}`;
    });
    const userCard = document.querySelector("[data-sidebar-user]");
    userCard.href = `/profile/${encodeURIComponent(currentUser.username)}`;
    userCard.replaceChildren(
      makeAvatar(currentUser),
      makeElement("span", "sidebar-user-copy")
    );
    userCard.querySelector(".sidebar-user-copy").append(
      makeElement("strong", "", currentUser.fullName),
      makeElement("small", "", `@${currentUser.username}`)
    );
    await loadNotifications(true);
    window.setInterval(() => loadNotifications(), 30000);
  } catch (error) {
    if (error.status === 401) {
      window.location.assign("/login.html");
      return;
    }
    setStatus(error.message, true);
  }
}

initializeNotifications();
