const searchForm = document.querySelector("[data-search-form]");
const searchInput = document.querySelector("[data-search-input]");
const clearSearchButton = document.querySelector("[data-clear-search]");
const searchResultsSection = document.querySelector("[data-search-results]");
const searchUsersList = document.querySelector("[data-search-users]");
const exploreStatus = document.querySelector("[data-explore-status]");
const suggestedUsersList = document.querySelector("[data-suggested-users]");
const popularPostsList = document.querySelector("[data-popular-posts]");
const userCards = new Map();
let csrfToken = "";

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

function showExploreStatus(message, isError = false) {
  exploreStatus.textContent = message;
  exploreStatus.classList.toggle("is-error", isError);
}

function rememberUser(user) {
  const existing = userCards.get(user.id) || [];
  existing.push(user);
  userCards.set(user.id, existing);
}

function updateUserCards(userId) {
  const users = userCards.get(userId) || [];
  for (const user of users) {
    document.querySelectorAll("[data-follow-user]").forEach((button) => {
      if (Number(button.dataset.followUser) !== userId) return;
      button.textContent = user.isFollowing ? "Following" : "Follow";
      button.classList.toggle("is-following", user.isFollowing);
      button.setAttribute("aria-pressed", String(user.isFollowing));
      button.setAttribute("aria-label", `${user.isFollowing ? "Unfollow" : "Follow"} @${user.username}`);
      button.disabled = false;
    });
    document.querySelectorAll("[data-followers-for]").forEach((count) => {
      if (Number(count.dataset.followersFor) === userId) {
        count.textContent = `${user.followersCount} followers`;
      }
    });
  }
}

async function toggleFollow(user, button) {
  if (user.isFollowing) {
    const confirmed = await window.connectlyUI.confirm({
      title: `Unfollow @${user.username}?`,
      message: "You can follow this person again whenever you like.",
      confirmLabel: "Unfollow"
    });
    if (!confirmed) return;
  }

  button.disabled = true;
  try {
    const result = await requestJson(`/api/profiles/${encodeURIComponent(user.username)}/follow`, {
      method: user.isFollowing ? "DELETE" : "PUT",
      headers: { "X-CSRF-Token": csrfToken }
    });
    const linkedUsers = userCards.get(user.id) || [user];
    linkedUsers.forEach((linkedUser) => {
      linkedUser.isFollowing = result.following;
      linkedUser.followersCount = result.followersCount;
    });
    updateUserCards(user.id);
    showExploreStatus(
      result.following ? `You’re now following @${user.username}.` : `You unfollowed @${user.username}.`
    );
  } catch (error) {
    button.disabled = false;
    showExploreStatus(error.message, true);
  }
}

function renderUsers(users, container, emptyMessage) {
  container.replaceChildren();
  if (users.length === 0) {
    container.append(makeElement("p", "explore-empty", emptyMessage));
    return;
  }

  for (const user of users) {
    rememberUser(user);
    const card = makeElement("article", "explore-user-card");
    const link = document.createElement("a");
    link.className = "explore-user-profile";
    link.href = `/profile/${encodeURIComponent(user.username)}`;
    link.append(makeAvatar(user));
    const details = makeElement("span", "explore-user-copy");
    const metadata = makeElement("small");
    const followerCount = makeElement("span", "", `${user.followersCount} followers`);
    followerCount.dataset.followersFor = String(user.id);
    metadata.append(
      makeElement("span", "", `${user.postCount} ${user.postCount === 1 ? "post" : "posts"} · `),
      followerCount
    );
    details.append(
      makeElement("strong", "", user.fullName),
      makeElement("span", "", `@${user.username}`),
      metadata
    );
    link.append(details);
    card.append(link);

    if (user.isSelf) {
      card.append(makeElement("span", "explore-self-label", "You"));
    } else {
      const followButton = makeElement("button", `button button-small explore-follow-button${user.isFollowing ? " is-following" : ""}`, user.isFollowing ? "Following" : "Follow");
      followButton.type = "button";
      followButton.dataset.followUser = String(user.id);
      followButton.setAttribute("aria-pressed", String(user.isFollowing));
      followButton.setAttribute("aria-label", `${user.isFollowing ? "Unfollow" : "Follow"} @${user.username}`);
      followButton.addEventListener("click", () => toggleFollow(user, followButton));
      card.append(followButton);
    }

    container.append(card);
  }
}

function renderPopularPosts(posts) {
  popularPostsList.replaceChildren();
  if (posts.length === 0) {
    popularPostsList.append(makeElement("p", "explore-empty", "The community’s favorites will show up here."));
    return;
  }

  for (const post of posts) {
    const card = makeElement("article", "popular-explore-post");
    if (post.imagePath) {
      const image = document.createElement("img");
      image.className = "popular-explore-image";
      image.src = post.imagePath;
      image.alt = post.body ? `Post by @${post.username}: ${post.body.slice(0, 90)}` : `Photo shared by @${post.username}`;
      image.loading = "lazy";
      image.decoding = "async";
      card.append(image);
    }

    const author = document.createElement("a");
    author.className = "popular-explore-author";
    author.href = `/profile/${encodeURIComponent(post.username)}`;
    author.append(makeAvatar(post), makeElement("strong", "", `@${post.username}`));
    card.append(author);
    if (post.body) {
      card.append(makeElement("p", "popular-explore-body", post.body));
    } else if (!post.imagePath) {
      card.append(makeElement("p", "popular-explore-body", "A moment shared with the community."));
    }
    card.append(
      makeElement("span", "popular-explore-counts", `♡ ${post.likeCount}  ·  ◌ ${post.commentCount}`)
    );
    popularPostsList.append(card);
  }
}

async function loadSearchResults(query) {
  const result = await requestJson(`/api/explore/search?q=${encodeURIComponent(query)}`);
  searchResultsSection.hidden = false;
  document.querySelector("[data-results-heading]").textContent = `People matching “${result.query}”`;
  document.querySelector("[data-results-count]").textContent =
    `${result.users.length} ${result.users.length === 1 ? "person" : "people"}`;
  renderUsers(result.users, searchUsersList, "No one matched that search. Try another name or username.");
  document.querySelector("[data-explore-welcome]").hidden = true;
}

async function initializeExplore() {
  try {
    const session = await requestJson("/api/auth/me");
    csrfToken = session.csrfToken;
    const profileLink = `/profile/${encodeURIComponent(session.user.username)}`;
    document.querySelectorAll("[data-my-profile]").forEach((link) => {
      link.href = profileLink;
    });
    const userCard = document.querySelector("[data-sidebar-user]");
    userCard.replaceChildren(
      makeAvatar(session.user),
      makeElement("span", "sidebar-user-copy")
    );
    userCard.querySelector(".sidebar-user-copy").append(
      makeElement("strong", "", session.user.fullName),
      makeElement("small", "", `@${session.user.username}`)
    );

    const explore = await requestJson("/api/explore");
    renderUsers(explore.suggestedUsers, suggestedUsersList, "You’re all caught up. Check back as more people join.");
    renderPopularPosts(explore.popularPosts);

    const query = new URLSearchParams(window.location.search).get("q") || "";
    const searching = window.location.pathname === "/search" || query.length > 0;
    if (searching && query.trim()) {
      searchInput.value = query;
      clearSearchButton.hidden = false;
      document.querySelector("[data-explore-title]").firstChild.textContent = "Search results ";
      document.querySelector("[data-explore-subtitle]").textContent = "A few people you might be looking for.";
      document.querySelector("[data-explore-welcome]").hidden = true;
      document.title = `Search: ${query.trim()} — Connectly`;
      try {
        await loadSearchResults(query.trim());
      } catch (error) {
        if (error.status === 401) throw error;
        searchResultsSection.hidden = false;
        document.querySelector("[data-results-heading]").textContent = `People matching “${query.trim()}”`;
        document.querySelector("[data-results-count]").textContent = "";
        searchUsersList.replaceChildren(makeElement("p", "explore-empty", error.message));
        showExploreStatus(error.message, true);
      }
    } else {
      searchResultsSection.hidden = true;
      document.querySelector("[data-explore-welcome]").hidden = false;
      document.title = "Explore — Connectly";
      if (searching) {
        window.location.replace("/explore");
      }
    }
  } catch (error) {
    if (error.status === 401) {
      window.location.assign("/login.html");
      return;
    }
    showExploreStatus(error.message, true);
    suggestedUsersList.replaceChildren(makeElement("p", "explore-empty", "Could not load suggestions."));
    popularPostsList.replaceChildren(makeElement("p", "explore-empty", "Could not load popular posts."));
  }
}

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = searchInput.value.trim();
  if (!query) {
    showExploreStatus("Enter a name or username to search.", true);
    searchInput.focus();
    return;
  }
  window.location.assign(`/search?q=${encodeURIComponent(query)}`);
});

searchInput.addEventListener("input", () => {
  clearSearchButton.hidden = !searchInput.value;
});

clearSearchButton.addEventListener("click", () => {
  window.location.assign("/explore");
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
    showExploreStatus(error.message, true);
  }
});

initializeExplore();
