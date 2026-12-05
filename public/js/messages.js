const messageSearch = document.querySelector("[data-message-search]");
const clearMessageSearch = document.querySelector("[data-clear-message-search]");
const searchResultsSection = document.querySelector("[data-message-search-results]");
const messageUsers = document.querySelector("[data-message-users]");
const conversationList = document.querySelector("[data-conversation-list]");
const conversationCount = document.querySelector("[data-conversation-count]");
const conversationEmpty = document.querySelector("[data-conversation-empty]");
const conversationActive = document.querySelector("[data-conversation-active]");
const conversationHeader = document.querySelector("[data-conversation-header]");
const conversationMessages = document.querySelector("[data-conversation-messages]");
const messageForm = document.querySelector("[data-message-form]");
const messageBody = messageForm.elements.body;
const messagesStatus = document.querySelector("[data-messages-status]");
let csrfToken = "";
let currentUser = null;
let conversations = [];
let selectedConversation = null;
let selectedConversationId = null;
let searchTimeout = null;
let refreshingConversation = false;
let refreshingInbox = false;

document.querySelectorAll("[data-current-year]").forEach((element) => {
  element.textContent = new Date().getFullYear();
});

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function makeAvatar(user, className = "") {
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
  const avatar = makeElement("span", `avatar avatar-tone-${tone} ${className}`.trim());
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
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Could not reach Connectly. Check that the server is running and try again.");
  }

  const responseText = await response.text();
  let result = {};
  if (responseText.trim()) {
    try {
      result = JSON.parse(responseText);
    } catch {
      const parseError = new Error(
        response.ok
          ? "The server returned an invalid response. Please try again."
          : `Request failed (${response.status}) with an invalid response.`
      );
      parseError.status = response.status;
      throw parseError;
    }
  } else if (response.status !== 204 && response.status !== 205) {
    const emptyResponseError = new Error(
      response.ok
        ? "The server returned an empty response. Please try again."
        : `Request failed (${response.status}).`
    );
    emptyResponseError.status = response.status;
    throw emptyResponseError;
  }

  if (!response.ok) {
    const errorMessage =
      result && typeof result === "object" && typeof result.error === "string"
        ? result.error
        : `Request failed (${response.status}).`;
    const error = new Error(errorMessage);
    error.status = response.status;
    throw error;
  }

  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error("The server returned an unexpected response. Please try again.");
  }

  return result;
}

function showMessagesStatus(message, isError = false) {
  messagesStatus.textContent = message;
  messagesStatus.classList.toggle("is-error", isError);
}

function updateMessageIndicator(unreadCount) {
  document.querySelectorAll("[data-message-count]").forEach((indicator) => {
    indicator.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    indicator.hidden = unreadCount === 0;
    indicator.parentElement.setAttribute(
      "aria-label",
      unreadCount === 0 ? "Messages" : `Messages, ${unreadCount} unread`
    );
  });
  window.dispatchEvent(new CustomEvent("connectly:unread-updated"));
}

function formatTime(value, includeDate = false) {
  if (!value) return "";
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, includeDate
    ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
    : { hour: "numeric", minute: "2-digit" }).format(date);
}

function makeConversationUser(conversation) {
  return {
    id: conversation.otherUserId,
    fullName: conversation.otherFullName,
    username: conversation.otherUsername,
    profileImagePath: conversation.otherProfileImagePath
  };
}

function renderConversations() {
  conversationList.replaceChildren();
  conversationCount.textContent = conversations.length ? String(conversations.length) : "";

  if (conversations.length === 0) {
    conversationList.append(makeElement("p", "message-list-placeholder", "Your conversations will live here. Search for someone to say hello."));
    return;
  }

  for (const conversation of conversations) {
    const row = makeElement(
      "button",
      `conversation-list-item${conversation.id === selectedConversationId ? " is-active" : ""}`
    );
    row.type = "button";
    row.setAttribute("aria-pressed", String(conversation.id === selectedConversationId));
    row.append(makeAvatar(makeConversationUser(conversation)));

    const copy = makeElement("span", "conversation-list-copy");
    copy.append(
      makeElement("strong", "", conversation.otherFullName),
      makeElement(
        "span",
        "conversation-last-message",
        conversation.lastMessage || `@${conversation.otherUsername} · Say hello`
      )
    );
    row.append(copy);
    const meta = makeElement("span", "conversation-list-meta");
    if (conversation.lastMessageAt) {
      meta.append(makeElement("time", "", formatTime(conversation.lastMessageAt, true)));
    }
    if (conversation.unreadCount > 0) {
      meta.append(makeElement("span", "conversation-unread-count", String(conversation.unreadCount)));
    }
    row.append(meta);
    row.addEventListener("click", () => openConversation(conversation));
    conversationList.append(row);
  }
}

function renderSearchUsers(users) {
  messageUsers.replaceChildren();
  if (users.length === 0) {
    messageUsers.append(makeElement("p", "message-search-empty", "No people found. Try another name or username."));
    return;
  }

  for (const user of users) {
    const row = makeElement("div", "message-search-user");
    row.append(makeAvatar(user));
    const copy = makeElement("span", "message-search-user-copy");
    copy.append(
      makeElement("strong", "", user.fullName),
      makeElement("span", "", `@${user.username}`)
    );
    row.append(copy);
    const startButton = makeElement("button", "message-start-button", "Message");
    startButton.type = "button";
    startButton.addEventListener("click", () => startConversation(user));
    row.append(startButton);
    messageUsers.append(row);
  }
}

async function searchUsers(query) {
  if (!query) {
    searchResultsSection.hidden = true;
    return;
  }
  searchResultsSection.hidden = false;
  messageUsers.replaceChildren(makeElement("p", "message-search-empty", "Searching people…"));
  try {
    const result = await requestJson(`/api/messages/users?q=${encodeURIComponent(query)}`);
    if (messageSearch.value.trim() !== query) return;
    if (!Array.isArray(result.users)) {
      throw new Error("The server returned unexpected search results. Please try again.");
    }
    renderSearchUsers(result.users);
  } catch (error) {
    messageUsers.replaceChildren(makeElement("p", "message-search-empty is-error", error.message));
  }
}

function renderConversationHeader(conversation) {
  const user = makeConversationUser(conversation);
  const backButton = makeElement("button", "message-back-button", "←");
  backButton.type = "button";
  backButton.setAttribute("aria-label", "Back to conversations");
  backButton.addEventListener("click", () => {
    selectedConversationId = null;
    selectedConversation = null;
    document.body.classList.remove("has-active-conversation");
    conversationActive.hidden = true;
    conversationEmpty.hidden = false;
    renderConversations();
  });
  const link = document.createElement("a");
  link.className = "conversation-header-person";
  link.href = `/profile/${encodeURIComponent(user.username)}`;
  link.append(makeAvatar(user, "conversation-header-avatar"));
  const copy = makeElement("span", "conversation-header-copy");
  copy.append(
    makeElement("strong", "", user.fullName),
    makeElement("span", "", `@${user.username}`)
  );
  link.append(copy);
  conversationHeader.replaceChildren(
    backButton,
    link,
    makeElement("span", "conversation-private-note", "Private conversation")
  );
}

function renderMessages(messages, shouldScroll = false) {
  const wasNearBottom =
    conversationMessages.scrollHeight - conversationMessages.scrollTop - conversationMessages.clientHeight < 90;
  conversationMessages.replaceChildren();

  if (messages.length === 0) {
    const empty = makeElement("div", "conversation-message-empty");
    empty.append(
      makeElement("span", "conversation-empty-icon", "✿"),
      makeElement("p", "", "This conversation is just beginning."),
      makeElement("span", "", "Send a little hello to get things started.")
    );
    conversationMessages.append(empty);
  } else {
    for (const message of messages) {
      const isOwnMessage = message.senderId === currentUser.id;
      const item = makeElement(
        "article",
        `chat-message${isOwnMessage ? " is-own-message" : ""}`
      );
      if (!isOwnMessage) {
        item.append(makeAvatar({
          fullName: message.senderFullName,
          username: message.senderUsername,
          profileImagePath: message.senderProfileImagePath
        }, "chat-message-avatar"));
      }

      const bubble = makeElement("div", "chat-message-content");
      bubble.append(makeElement("p", "chat-message-text", message.body));
      const timestamp = document.createElement("time");
      timestamp.className = "chat-message-time";
      const normalized = message.createdAt.includes("T")
        ? message.createdAt
        : `${message.createdAt.replace(" ", "T")}Z`;
      const date = new Date(normalized);
      if (!Number.isNaN(date.getTime())) timestamp.dateTime = date.toISOString();
      timestamp.textContent = formatTime(message.createdAt, true);
      bubble.append(timestamp);
      item.append(bubble);
      conversationMessages.append(item);
    }
  }

  if (shouldScroll || wasNearBottom) {
    conversationMessages.scrollTop = conversationMessages.scrollHeight;
  }
}

async function loadInbox(showLoading = false) {
  if (showLoading) {
    conversationList.replaceChildren(makeElement("p", "message-list-placeholder is-loading", "Loading your conversations…"));
  }
  try {
    const result = await requestJson("/api/messages/conversations");
    if (!Array.isArray(result.conversations)) {
      throw new Error("The server returned an unexpected conversations list. Please try again.");
    }
    conversations = result.conversations;
    renderConversations();
  } catch (error) {
    if (error.status === 401) {
      window.location.assign("/login.html");
      return;
    }
    if (showLoading) {
      conversationList.replaceChildren(makeElement("p", "message-list-placeholder is-error", error.message));
    } else {
      showMessagesStatus(error.message, true);
    }
  }
}

async function refreshUnreadCount() {
  try {
    const result = await requestJson("/api/messages/unread-count");
    if (!Number.isSafeInteger(result.unreadCount) || result.unreadCount < 0) {
      throw new Error("The server returned an unexpected unread message count.");
    }
    updateMessageIndicator(result.unreadCount);
  } catch (error) {
    if (error.status === 401) {
      window.location.assign("/login.html");
      return;
    }
    showMessagesStatus(error.message, true);
  }
}

async function loadConversationMessages(conversationId, shouldScroll = false) {
  const result = await requestJson(`/api/messages/conversations/${conversationId}/messages`);
  if (conversationId !== selectedConversationId) return;
  if (!Array.isArray(result.messages)) {
    throw new Error("The server returned an unexpected messages list. Please try again.");
  }
  renderMessages(result.messages, shouldScroll);
  await Promise.all([loadInbox(), refreshUnreadCount()]);
}

async function openConversation(conversation, shouldScroll = true) {
  selectedConversation = conversation;
  selectedConversationId = conversation.id;
  document.body.classList.add("has-active-conversation");
  conversationEmpty.hidden = true;
  conversationActive.hidden = false;
  renderConversationHeader(conversation);
  renderConversations();
  conversationMessages.replaceChildren(makeElement("p", "message-list-placeholder is-loading", "Loading messages…"));
  messageBody.focus();
  showMessagesStatus("");

  try {
    await loadConversationMessages(conversation.id, shouldScroll);
  } catch (error) {
    if (error.status === 401) {
      window.location.assign("/login.html");
      return;
    }
    conversationMessages.replaceChildren(makeElement("p", "message-list-placeholder is-error", error.message));
  }
}

async function startConversation(user) {
  showMessagesStatus("");
  try {
    const result = await requestJson("/api/messages/conversations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken
      },
      body: JSON.stringify({ userId: user.id })
    });
    await loadInbox();
    const conversation = conversations.find((item) => item.id === result.conversationId);
    if (!conversation) {
      throw new Error("Could not load the conversation. Please try again.");
    }
    messageSearch.value = "";
    clearMessageSearch.hidden = true;
    searchResultsSection.hidden = true;
    await openConversation(conversation);
  } catch (error) {
    showMessagesStatus(error.message, true);
  }
}

messageSearch.addEventListener("input", () => {
  clearMessageSearch.hidden = !messageSearch.value;
  window.clearTimeout(searchTimeout);
  const query = messageSearch.value.trim();
  if (!query) {
    searchResultsSection.hidden = true;
    return;
  }
  searchTimeout = window.setTimeout(() => searchUsers(query), 250);
});

document.querySelector("[data-message-search-form]").addEventListener("submit", (event) => {
  event.preventDefault();
  window.clearTimeout(searchTimeout);
  searchUsers(messageSearch.value.trim());
});

clearMessageSearch.addEventListener("click", () => {
  messageSearch.value = "";
  clearMessageSearch.hidden = true;
  searchResultsSection.hidden = true;
  window.clearTimeout(searchTimeout);
  messageSearch.focus();
});

messageForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = messageBody.value.trim();
  if (!body) {
    showMessagesStatus("Write a message before sending.", true);
    messageBody.focus();
    return;
  }
  if (!selectedConversation) return;

  const sendButton = document.querySelector("[data-send-message]");
  sendButton.disabled = true;
  try {
    await requestJson(
      `/api/messages/conversations/${selectedConversationId}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify({ body })
      }
    );
    messageBody.value = "";
    await loadConversationMessages(selectedConversationId, true);
    showMessagesStatus("");
  } catch (error) {
    showMessagesStatus(error.message, true);
  } finally {
    sendButton.disabled = false;
    messageBody.focus();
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
    showMessagesStatus(error.message, true);
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && selectedConversationId && !refreshingConversation) {
    refreshingConversation = true;
    loadConversationMessages(selectedConversationId).catch((error) => {
      showMessagesStatus(error.message, true);
    }).finally(() => {
      refreshingConversation = false;
    });
  } else if (document.visibilityState === "visible" && !selectedConversationId && !refreshingInbox) {
    refreshingInbox = true;
    Promise.all([loadInbox(), refreshUnreadCount()]).finally(() => {
      refreshingInbox = false;
    });
  }
});

async function initializeMessages() {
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

    await Promise.all([loadInbox(true), refreshUnreadCount()]);
    window.setInterval(() => {
      if (document.visibilityState === "visible") {
        if (selectedConversationId && !refreshingConversation) {
          refreshingConversation = true;
          loadConversationMessages(selectedConversationId)
            .catch((error) => showMessagesStatus(error.message, true))
            .finally(() => {
              refreshingConversation = false;
            });
        } else if (!refreshingInbox) {
          refreshingInbox = true;
          Promise.all([loadInbox(), refreshUnreadCount()]).finally(() => {
            refreshingInbox = false;
          });
        }
      }
    }, 15000);
  } catch (error) {
    if (error.status === 401) {
      window.location.assign("/login.html");
      return;
    }
    showMessagesStatus(error.message, true);
    conversationList.replaceChildren(makeElement("p", "message-list-placeholder is-error", error.message));
  }
}

initializeMessages();
