const profileStatus = document.querySelector("[data-profile-status]");
const profileEditor = document.querySelector("[data-profile-editor]");
const profileForm = document.querySelector("[data-profile-form]");
const profilePosts = document.querySelector("[data-profile-posts]");
const followButton = document.querySelector("[data-follow-button]");
const editButton = document.querySelector("[data-edit-profile]");
const followDialog = document.querySelector("[data-follow-dialog]");
const followListItems = document.querySelector("[data-follow-list-items]");
const followListTitle = document.querySelector("[data-follow-list-title]");
const followListStatus = document.querySelector("[data-follow-list-status]");
let csrfToken = "";
let profile = null;
let currentUser = null;
let posts = [];
const previewUrls = {};

document.querySelectorAll("[data-current-year]").forEach((element) => {
  element.textContent = new Date().getFullYear();
});

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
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

function showProfileStatus(message, isError = false) {
  profileStatus.textContent = message;
  profileStatus.classList.toggle("is-error", isError);
}

function initialsFor(user) {
  return (user.fullName || user.username || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function profileTone(username) {
  return Array.from(username || "connectly").reduce(
    (total, character) => total + character.charCodeAt(0),
    0
  ) % 5;
}

function setAvatar(element, user, className) {
  element.className = `avatar avatar-tone-${profileTone(user.username)} ${className || ""}`.trim();
  element.replaceChildren();
  if (user.profileImagePath) {
    const image = document.createElement("img");
    image.className = "avatar-photo";
    image.src = user.profileImagePath;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    element.append(image);
  } else {
    element.textContent = initialsFor(user);
  }
}

function formatJoinedDate(value) {
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "";
  return `Joined ${new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(date)}`;
}

function populateEditor() {
  profileForm.elements.fullName.value = profile.fullName;
  profileForm.elements.username.value = profile.username;
  profileForm.elements.bio.value = profile.bio || "";
  for (const [field, path, previewSelector, nameSelector] of [
    ["profileImage", profile.profileImagePath, "[data-profile-image-preview]", "[data-profile-image-name]"],
    ["coverImage", profile.coverImagePath, "[data-cover-image-preview]", "[data-cover-image-name]"]
  ]) {
    const input = profileForm.elements[field];
    const preview = profileForm.querySelector(previewSelector);
    const name = profileForm.querySelector(nameSelector);
    input.value = "";
    if (path) {
      preview.src = path;
      preview.decoding = "async";
    } else {
      preview.removeAttribute("src");
    }
    preview.hidden = !path;
    name.textContent = path ? "Current image · choose to replace" : "No image selected";
  }
}

function updateProfileHeader() {
  document.querySelector("[data-profile-name]").textContent = profile.fullName;
  document.querySelector("[data-profile-username]").textContent = `@${profile.username}`;
  document.querySelector("[data-profile-bio]").textContent = profile.bio || "No bio yet — tell your story.";
  document.querySelector("[data-post-count]").textContent = String(profile.postCount);
  document.querySelector("[data-followers-count]").textContent = String(profile.followersCount);
  document.querySelector("[data-following-count]").textContent = String(profile.followingCount);
  document.querySelector("[data-profile-joined]").textContent = formatJoinedDate(profile.joinedAt);

  const avatar = document.querySelector("[data-profile-avatar]");
  setAvatar(avatar, profile, "profile-avatar");
  const coverImage = document.querySelector("[data-cover-image]");
  const coverArt = document.querySelector("[data-cover-art]");
  coverImage.hidden = !profile.coverImagePath;
  coverArt.hidden = Boolean(profile.coverImagePath);
  if (profile.coverImagePath) {
    coverImage.src = profile.coverImagePath;
    coverImage.decoding = "async";
  } else {
    coverImage.removeAttribute("src");
  }

  editButton.hidden = !profile.isOwnProfile;
  followButton.hidden = profile.isOwnProfile;
  followButton.textContent = profile.isFollowing ? "Following" : "Follow";
  followButton.setAttribute("aria-pressed", String(profile.isFollowing));
  followButton.classList.toggle("is-following", profile.isFollowing);

  const profileLink = `/profile/${encodeURIComponent(currentUser.username)}`;
  document.querySelectorAll("[data-my-profile]").forEach((link) => {
    link.href = profileLink;
  });
  const userCard = document.querySelector("[data-sidebar-user]");
  userCard.href = profileLink;
  const sidebarAvatar = makeElement("span");
  setAvatar(sidebarAvatar, currentUser);
  const sidebarCopy = makeElement("span", "sidebar-user-copy");
  sidebarCopy.append(
    makeElement("strong", "", currentUser.fullName),
    makeElement("small", "", `@${currentUser.username}`)
  );
  userCard.replaceChildren(sidebarAvatar, sidebarCopy);
}

function renderPosts() {
  profilePosts.replaceChildren();
  document.querySelector("[data-posts-total]").textContent =
    `${profile.postCount} ${profile.postCount === 1 ? "post" : "posts"}`;

  if (posts.length === 0) {
    profilePosts.append(makeElement("div", "feed-card profile-post-empty", "No posts yet. When they share a moment, it will show up here."));
    return;
  }

  for (const post of posts) {
    const tile = makeElement("article", "profile-post-tile");
    if (post.imagePath) {
      const image = document.createElement("img");
      image.className = "profile-post-image";
      image.src = post.imagePath;
      image.alt = post.body ? `Post: ${post.body.slice(0, 100)}` : `Photo shared by @${profile.username}`;
      image.loading = "lazy";
      image.decoding = "async";
      tile.append(image);
    } else {
      tile.append(makeElement("div", "profile-post-text-art", post.body || "A moment shared"));
    }

    const overlay = makeElement("div", "profile-post-overlay");
    if (post.imagePath && post.body) {
      overlay.append(makeElement("p", "profile-post-caption", post.body));
    }
    overlay.append(
      makeElement("span", "profile-post-engagement", `♡ ${post.likeCount}  ·  ◌ ${post.commentCount}`)
    );
    tile.append(overlay);
    profilePosts.append(tile);
  }
}

function renderProfile() {
  updateProfileHeader();
  renderPosts();
  populateEditor();
}

function revokePreview(fieldName) {
  if (previewUrls[fieldName]) {
    URL.revokeObjectURL(previewUrls[fieldName]);
    delete previewUrls[fieldName];
  }
}

function setPreview(fieldName, fileInput, preview, name) {
  revokePreview(fieldName);
  const file = fileInput.files[0];
  if (!file) {
    const currentPath = fieldName === "profileImage" ? profile.profileImagePath : profile.coverImagePath;
    if (currentPath) {
      preview.src = currentPath;
      preview.decoding = "async";
    } else {
      preview.removeAttribute("src");
    }
    preview.hidden = !currentPath;
    name.textContent = currentPath ? "Current image · choose to replace" : "No image selected";
    return;
  }

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
    fileInput.value = "";
    showProfileStatus("Choose a JPEG, PNG, or WebP image up to 5 MB.", true);
    setPreview(fieldName, fileInput, preview, name);
    return;
  }

  previewUrls[fieldName] = URL.createObjectURL(file);
  preview.src = previewUrls[fieldName];
  preview.decoding = "async";
  preview.hidden = false;
  name.textContent = file.name;
  showProfileStatus("");
}

function renderProfilePostGrid(result) {
  profile = result.profile;
  posts = result.posts;
  renderProfile();
}

async function loadProfile(username) {
  const result = await requestJson(`/api/profiles/${encodeURIComponent(username)}`);
  renderProfilePostGrid(result);
}

function renderFollowList(users) {
  followListItems.replaceChildren();
  if (users.length === 0) {
    followListItems.append(makeElement("p", "follow-list-empty", "No one here just yet."));
    return;
  }

  for (const user of users) {
    const link = makeElement("a", "follow-list-user");
    link.href = `/profile/${encodeURIComponent(user.username)}`;
    const avatar = makeElement("span");
    setAvatar(avatar, user);
    const details = makeElement("span", "follow-list-user-copy");
    details.append(
      makeElement("strong", "", user.fullName),
      makeElement("span", "", `@${user.username}`)
    );
    link.append(avatar, details);
    followListItems.append(link);
  }
}

document.querySelectorAll("[data-follow-list]").forEach((button) => {
  button.addEventListener("click", async () => {
    if (!profile) return;
    const listType = button.dataset.followList;
    followListTitle.textContent = listType === "followers" ? "Followers" : "Following";
    followListStatus.textContent = "";
    followListItems.replaceChildren(makeElement("p", "follow-list-empty", "Loading people…"));
    followDialog.showModal();

    try {
      const result = await requestJson(
        `/api/profiles/${encodeURIComponent(profile.username)}/${listType}`
      );
      renderFollowList(result.users);
    } catch (error) {
      followListItems.replaceChildren();
      followListStatus.textContent = error.message;
    }
  });
});

document.querySelector("[data-close-follow-list]").addEventListener("click", () => {
  followDialog.close();
});

followDialog.addEventListener("click", (event) => {
  if (event.target === followDialog) followDialog.close();
});

followButton.addEventListener("click", async () => {
  if (!profile) return;
  if (profile.isFollowing) {
    const confirmed = await window.connectlyUI.confirm({
      title: `Unfollow @${profile.username}?`,
      message: "You can follow this person again whenever you like.",
      confirmLabel: "Unfollow"
    });
    if (!confirmed) return;
  }

  followButton.disabled = true;
  try {
    const result = await requestJson(`/api/profiles/${encodeURIComponent(profile.username)}/follow`, {
      method: profile.isFollowing ? "DELETE" : "PUT",
      headers: { "X-CSRF-Token": csrfToken }
    });
    profile.isFollowing = result.following;
    profile.followersCount = result.followersCount;
    updateProfileHeader();
    showProfileStatus(result.following ? `You’re now following @${profile.username}.` : `You unfollowed @${profile.username}.`);
  } catch (error) {
    showProfileStatus(error.message, true);
  } finally {
    followButton.disabled = false;
  }
});

editButton.addEventListener("click", () => {
  showProfileStatus("");
  profileEditor.hidden = false;
  editButton.setAttribute("aria-expanded", "true");
  populateEditor();
  profileForm.elements.fullName.focus();
});

document.querySelector("[data-cancel-edit]").addEventListener("click", () => {
  Object.keys(previewUrls).forEach(revokePreview);
  populateEditor();
  profileEditor.hidden = true;
  editButton.setAttribute("aria-expanded", "false");
  showProfileStatus("");
});

for (const [fieldName, inputSelector, previewSelector, nameSelector] of [
  ["profileImage", "#profile-image-file", "[data-profile-image-preview]", "[data-profile-image-name]"],
  ["coverImage", "#cover-image-file", "[data-cover-image-preview]", "[data-cover-image-name]"]
]) {
  const input = document.querySelector(inputSelector);
  input.addEventListener("change", () => {
    setPreview(
      fieldName,
      input,
      document.querySelector(previewSelector),
      document.querySelector(nameSelector)
    );
  });
}

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showProfileStatus("");
  const saveButton = document.querySelector("[data-save-profile]");
  saveButton.disabled = true;
  try {
    const result = await requestJson("/api/profiles/me", {
      method: "PUT",
      headers: { "X-CSRF-Token": csrfToken },
      body: new FormData(profileForm)
    });
    currentUser = { ...currentUser, ...result.user };
    profile = { ...profile, ...result.user };
    history.replaceState(null, "", `/profile/${encodeURIComponent(profile.username)}`);
    Object.keys(previewUrls).forEach(revokePreview);
    renderProfile();
    profileEditor.hidden = true;
    editButton.setAttribute("aria-expanded", "false");
    showProfileStatus("Your profile has been updated.");
  } catch (error) {
    showProfileStatus(error.message, true);
  } finally {
    saveButton.disabled = false;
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
    showProfileStatus(error.message, true);
  }
});

async function initializeProfile() {
  try {
    const session = await requestJson("/api/auth/me");
    csrfToken = session.csrfToken;
    currentUser = session.user;
    const pathUsername = decodeURIComponent(window.location.pathname.split("/")[2] || "");
    await loadProfile(pathUsername || session.user.username);
  } catch (error) {
    if (error.status === 401) {
      window.location.assign("/login.html");
      return;
    }

    showProfileStatus(error.message, true);
    profilePosts.replaceChildren(makeElement("div", "feed-card profile-post-empty", "Could not load this profile."));
  }
}

initializeProfile();
