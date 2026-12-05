const postList = document.querySelector("[data-post-list]");
const feedStatus = document.querySelector("[data-feed-status]");
const postForm = document.querySelector("[data-post-form]");
const imageInput = document.querySelector("#post-image");
const imagePreview = document.querySelector("[data-image-preview]");
const cancelPostButton = document.querySelector("[data-cancel-post]");
const loadMorePostsButton = document.querySelector("[data-feed-more]");
let csrfToken = "";
let currentUserId = 0;
let previewUrl = "";
let currentFeedPage = 1;
let feedHasMore = false;
let loadingMorePosts = false;

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function makeIcon(name, className) {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.classList.add(className, "icon");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `/icons.svg#${name}`);
  icon.append(use);
  return icon;
}

function makeAvatar(name, username, extraClass = "", imagePath = null) {
  const initials = (name || username || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  const tone = Array.from(username || name || "connectly").reduce(
    (total, character) => total + character.charCodeAt(0),
    0
  ) % 5;
  const avatar = makeElement("span", `avatar avatar-tone-${tone} ${extraClass}`.trim());
  avatar.setAttribute("aria-hidden", "true");
  if (imagePath) {
    const image = document.createElement("img");
    image.className = "avatar-photo";
    image.src = imagePath;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    avatar.append(image);
  } else {
    avatar.textContent = initials;
  }
  return avatar;
}

function parseTimestamp(value) {
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatPostTimestamp(value) {
  const date = parseTimestamp(value);
  if (!date) return value;

  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function timeAgo(value) {
  const date = parseTimestamp(value);
  if (!date) return "";

  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 10080) return `${Math.floor(minutes / 1440)}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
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

function showFeedStatus(message, isError = false) {
  feedStatus.textContent = message;
  feedStatus.classList.toggle("is-error", isError);
}

function updateCancelButton() {
  cancelPostButton.disabled = !postForm.elements.body.value && !imageInput.files.length;
}

function clearPostDraft(shouldFocus = false) {
  postForm.reset();
  document.querySelector("[data-selected-image]").textContent = "";
  imagePreview.replaceChildren();
  imagePreview.hidden = true;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = "";
  showFeedStatus("");
  updateCancelButton();

  if (shouldFocus) {
    postForm.elements.body.focus();
  }
}

function setCurrentUser(user) {
  currentUserId = user.id;
  document.querySelectorAll("[data-current-avatar]").forEach((container) => {
    container.replaceChildren(makeAvatar(user.fullName, user.username, "", user.profileImagePath));
  });

  const userCard = document.querySelector("[data-sidebar-user]");
  userCard.replaceChildren(
    makeAvatar(user.fullName, user.username, "", user.profileImagePath),
    makeElement("span", "sidebar-user-copy")
  );
  const details = userCard.querySelector(".sidebar-user-copy");
  details.append(makeElement("strong", "", user.fullName), makeElement("small", "", `@${user.username}`));
  document.querySelectorAll("[data-my-profile]").forEach((link) => {
    link.href = `/profile/${encodeURIComponent(user.username)}`;
  });
  if (userCard.tagName === "A") {
    userCard.href = `/profile/${encodeURIComponent(user.username)}`;
  }
  document.querySelector("[data-feed-date]").textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric"
  }).format(new Date());
}

function renderStories(storyUsers) {
  const stories = document.querySelector("[data-stories]");
  stories.replaceChildren();

  const ownStory = makeElement("button", "story-item own-story");
  ownStory.type = "button";
  ownStory.append(makeElement("span", "story-avatar story-add", "+"));
  ownStory.append(makeElement("span", "story-name", "Your story"));
  ownStory.addEventListener("click", () => {
    document.querySelector("#post-body").focus();
    document.querySelector(".composer-card").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  stories.append(ownStory);

  for (const user of storyUsers) {
    const story = document.createElement("a");
    story.className = "story-item";
    story.href = `#post-${user.postId}`;
    const avatar = makeElement("span", "story-avatar");
    avatar.append(makeAvatar(user.fullName, user.username, "", user.profileImagePath));
    story.append(avatar);
    story.append(makeElement("span", "story-name", user.username));
    stories.append(story);
  }

  document.querySelector("[data-story-count]").textContent =
    storyUsers.length > 0 ? `${storyUsers.length + 1} people` : "";
}

function renderSuggestedUsers(users) {
  const list = document.querySelector("[data-suggestions]");
  list.replaceChildren();

  if (users.length === 0) {
    list.append(makeElement("p", "rail-empty", "Invite a friend and start growing your circle."));
    return;
  }

  for (const user of users) {
    const row = makeElement("a", "suggested-user");
    row.href = `/profile/${encodeURIComponent(user.username)}`;
    row.append(makeAvatar(user.fullName, user.username, "", user.profileImagePath));
    const details = makeElement("div", "suggested-user-details");
    details.append(
      makeElement("strong", "", user.fullName),
      makeElement("span", "", `@${user.username}`)
    );
    row.append(details, makeElement("span", "suggested-post-count", `${user.postCount} posts`));
    list.append(row);
  }
}

function renderTrendingTopics(topics) {
  const list = document.querySelector("[data-trending]");
  list.replaceChildren();

  if (topics.length === 0) {
    list.append(makeElement("p", "rail-empty", "Topics appear as people post."));
    return;
  }

  topics.forEach((topic, index) => {
    const row = makeElement("div", "trending-topic");
    const number = makeElement("span", "topic-number", String(index + 1).padStart(2, "0"));
    const details = makeElement("div", "topic-details");
    details.append(
      makeElement("strong", "", topic.topic),
      makeElement("span", "", `${topic.postCount} ${topic.postCount === 1 ? "post" : "posts"}`)
    );
    row.append(number, details);
    list.append(row);
  });
}

function renderPopularPosts(posts) {
  const list = document.querySelector("[data-popular]");
  list.replaceChildren();

  if (posts.length === 0) {
    list.append(makeElement("p", "rail-empty", "The community's favorites will show up here."));
    return;
  }

  posts.forEach((post, index) => {
    const link = document.createElement("a");
    link.className = "popular-post";
    link.href = `#post-${post.id}`;
    const rank = makeElement("span", "popular-rank", String(index + 1).padStart(2, "0"));
    const details = makeElement("span", "popular-post-copy");
    const excerpt = post.body || "A photo shared with the community";
    details.append(
      makeElement("strong", "", excerpt.length > 76 ? `${excerpt.slice(0, 76)}…` : excerpt),
      makeElement("small", "", `by @${post.username} · ${post.likeCount} likes`)
    );
    link.append(rank, details);
    list.append(link);
  });
}

function makeComment(comment, postId) {
  const row = makeElement("div", "comment-item");
  row.dataset.commentId = String(comment.id);
  row.dataset.createdAt = comment.createdAt;
  row.append(makeAvatar(comment.fullName, comment.username, "comment-avatar", comment.profileImagePath));
  const details = makeElement("div", "comment-copy");
  const heading = makeElement("div", "comment-heading");
  const timestamp = parseTimestamp(comment.createdAt);
  const formattedTimestamp = formatPostTimestamp(comment.createdAt);
  const commentTime = document.createElement("time");
  commentTime.className = "comment-time";
  if (timestamp) {
    commentTime.dateTime = timestamp.toISOString();
    commentTime.title = `Commented ${formattedTimestamp}`;
  }
  commentTime.textContent = formattedTimestamp;
  heading.append(
    makeElement("strong", "", comment.fullName),
    makeElement("span", "", `@${comment.username}`),
    commentTime
  );
  details.append(heading, makeElement("p", "", comment.body));
  row.append(details);

  if (comment.userId === currentUserId) {
    const deleteButton = makeElement("button", "delete-comment", "×");
    deleteButton.type = "button";
    deleteButton.setAttribute("aria-label", `Delete your comment by @${comment.username}`);
    deleteButton.title = "Delete your comment";
    deleteButton.addEventListener("click", async () => {
      const confirmed = await window.connectlyUI.confirm({
        title: "Delete this comment?",
        message: "This comment will be removed from the conversation.",
        confirmLabel: "Delete comment",
        danger: true
      });
      if (!confirmed) return;

      deleteButton.disabled = true;
      try {
        const result = await requestJson(`/api/posts/${postId}/comments/${comment.id}`, {
          method: "DELETE",
          headers: { "X-CSRF-Token": csrfToken }
        });
        row.remove();
        post.commentCount = result.commentCount;
        updateCommentCount(postId, result.commentCount);
        const list = document.querySelector(`#comments-${postId} .comment-list`);
        if (list.querySelectorAll(".comment-item").length === 0) {
          list.replaceChildren(makeElement("p", "comment-empty", "No comments yet. Be the first to comment."));
        }
        showFeedStatus("Your comment was deleted.");
      } catch (error) {
        showFeedStatus(error.message, true);
        deleteButton.disabled = false;
      }
    });
    row.append(deleteButton);
  }

  return row;
}

function updateCommentCount(postId, count) {
  const commentButton = document.querySelector(`#post-${postId} [data-comment-button]`);
  commentButton.dataset.commentCount = String(count);
  commentButton.querySelector(".action-count").textContent = String(count);
  const commentArea = document.querySelector(`#comments-${postId}`);
  const moreButton = commentArea.querySelector("[data-view-comments]");
  const visibleComments = commentArea.querySelectorAll(".comment-item").length;
  if (count <= visibleComments) commentArea.dataset.loadedAll = "true";
  if (moreButton) {
    const hasMoreComments = commentArea.dataset.loadedAll !== "true" && count > visibleComments;
    moreButton.textContent = hasMoreComments ? `View all ${count} comments` : "";
    moreButton.hidden = !hasMoreComments;
  }
}

function updateCommentCursor(area) {
  const firstComment = area.querySelector(".comment-item");
  if (!firstComment) {
    delete area.dataset.beforeCreatedAt;
    delete area.dataset.beforeId;
    return;
  }
  area.dataset.beforeCreatedAt = firstComment.dataset.createdAt;
  area.dataset.beforeId = firstComment.dataset.commentId;
}

function createCommentArea(post) {
  const area = makeElement("section", "comment-area");
  area.id = `comments-${post.id}`;
  area.setAttribute("aria-label", "Comments");
  const list = makeElement("div", "comment-list");
  const moreButton = makeElement("button", "view-comments");
  moreButton.type = "button";
  moreButton.dataset.viewComments = "";
  moreButton.hidden = post.commentCount <= post.latestComments.length;
  moreButton.textContent = moreButton.hidden ? "" : `View all ${post.commentCount} comments`;
  post.latestComments.forEach((comment) => list.append(makeComment(comment, post.id)));
  if (post.latestComments.length === 0) {
    list.append(makeElement("p", "comment-empty", "No comments yet. Be the first to comment."));
  }

  const form = makeElement("form", "comment-form");
  form.id = `comment-form-${post.id}`;
  form.hidden = true;
  const input = document.createElement("input");
  input.name = "body";
  input.type = "text";
  input.maxLength = 1000;
  input.placeholder = "Write a thoughtful reply…";
  input.setAttribute("aria-label", "Write a comment");
  input.required = true;
  const submit = makeElement("button", "comment-submit", "Reply");
  submit.type = "submit";
  const status = makeElement("p", "comment-status");
  status.setAttribute("role", "status");
  form.append(input, submit);
  area.append(list, moreButton, form, status);
  area.dataset.loadedAll = String(post.commentCount <= post.latestComments.length);
  updateCommentCursor(area);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body) return;

    submit.disabled = true;
    try {
      const result = await requestJson(`/api/posts/${post.id}/comments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify({ body })
      });
      const emptyState = list.querySelector(".comment-empty");
      if (emptyState) emptyState.remove();
      if (!area.dataset.loadedAll && list.querySelectorAll(".comment-item").length >= 3) {
        list.querySelector(".comment-item").remove();
      }
      list.append(makeComment(result.comment, post.id));
      updateCommentCursor(area);
      input.value = "";
      status.textContent = "";
      status.classList.remove("is-error");
      post.commentCount = result.commentCount;
      updateCommentCount(post.id, post.commentCount);
    } catch (error) {
      status.textContent = error.message;
      status.classList.add("is-error");
    } finally {
      submit.disabled = false;
    }
  });

  moreButton.addEventListener("click", async () => {
    moreButton.disabled = true;
    moreButton.textContent = "Loading comments…";
    moreButton.classList.remove("is-error");

    try {
      const query = new URLSearchParams({
        beforeCreatedAt: area.dataset.beforeCreatedAt,
        beforeId: area.dataset.beforeId,
        limit: "20"
      });
      const result = await requestJson(`/api/posts/${post.id}/comments?${query}`);
      const fragment = document.createDocumentFragment();
      result.comments.forEach((comment) => fragment.append(makeComment(comment, post.id)));
      if (list.querySelector(".comment-empty")) list.replaceChildren();
      if (fragment.childNodes.length) {
        list.insertBefore(fragment, list.firstChild);
      }
      area.dataset.loadedAll = String(!result.pagination.hasMore);
      if (result.pagination.nextCursor) {
        area.dataset.beforeCreatedAt = result.pagination.nextCursor.createdAt;
        area.dataset.beforeId = String(result.pagination.nextCursor.id);
      }
      updateCommentCount(post.id, post.commentCount);
    } catch (error) {
      moreButton.textContent = `Could not load comments: ${error.message}`;
      moreButton.classList.add("is-error");
    } finally {
      moreButton.disabled = false;
      if (!moreButton.classList.contains("is-error")) updateCommentCount(post.id, post.commentCount);
    }
  });

  return area;
}

function renderPost(post) {
  const card = makeElement("article", "feed-card post-card");
  card.id = `post-${post.id}`;
  const header = makeElement("header", "post-header");
  const author = makeElement("a", "post-author");
  author.href = `/profile/${encodeURIComponent(post.username)}`;
  author.append(makeAvatar(post.fullName, post.username, "", post.profileImagePath));
  const authorDetails = makeElement("div", "post-author-details");
  const postTime = document.createElement("time");
  const timestamp = parseTimestamp(post.createdAt);
  const formattedTimestamp = formatPostTimestamp(post.createdAt);
  postTime.className = "post-time";
  if (timestamp) {
    postTime.dateTime = timestamp.toISOString();
    postTime.title = `Posted ${formattedTimestamp}`;
  }
  postTime.textContent = `@${post.username} · ${formattedTimestamp}`;
  authorDetails.append(
    makeElement("strong", "", post.fullName),
    postTime
  );
  author.append(authorDetails);
  header.append(author, makeElement("span", "post-menu-mark", "✦"));
  card.append(header);

  if (post.body) {
    card.append(makeElement("p", "post-description", post.body));
  }

  if (post.imagePath) {
    const image = document.createElement("img");
    image.className = "post-image";
    image.src = post.imagePath;
    image.alt = `Photo shared by ${post.fullName}`;
    image.loading = "lazy";
    image.decoding = "async";
    card.append(image);
  }

  const actionBar = makeElement("div", "post-actions");
  const likeButton = makeElement("button", `post-action like-action${post.likedByMe ? " is-liked" : ""}`);
  likeButton.type = "button";
  likeButton.dataset.likeButton = "";
  likeButton.setAttribute("aria-pressed", String(Boolean(post.likedByMe)));
  likeButton.append(makeIcon("heart", "action-icon"));
  likeButton.append(makeElement("span", "action-label", "Like"));
  likeButton.append(makeElement("span", "action-count", String(post.likeCount)));

  const commentButton = makeElement("button", "post-action");
  commentButton.type = "button";
  commentButton.dataset.commentButton = "";
  commentButton.dataset.commentCount = String(post.commentCount);
  commentButton.setAttribute("aria-expanded", "false");
  commentButton.setAttribute("aria-controls", `comment-form-${post.id}`);
  commentButton.append(makeIcon("comment", "action-icon"));
  commentButton.append(makeElement("span", "action-label", "Comment"));
  commentButton.append(makeElement("span", "action-count", String(post.commentCount)));

  const shareButton = makeElement("button", "post-action share-action");
  shareButton.type = "button";
  shareButton.append(makeIcon("share", "action-icon"), makeElement("span", "action-label", "Share"));
  actionBar.append(likeButton, commentButton, shareButton);
  card.append(actionBar);

  const commentArea = createCommentArea(post);
  card.append(commentArea);

  likeButton.addEventListener("click", async () => {
    const shouldLike = likeButton.getAttribute("aria-pressed") !== "true";
    likeButton.disabled = true;
    try {
      const result = await requestJson(`/api/posts/${post.id}/like`, {
        method: shouldLike ? "PUT" : "DELETE",
        headers: { "X-CSRF-Token": csrfToken }
      });
      likeButton.setAttribute("aria-pressed", String(result.liked));
      likeButton.classList.toggle("is-liked", result.liked);
      likeButton.querySelector(".action-count").textContent = String(result.likeCount);
    } catch (error) {
      showFeedStatus(error.message, true);
    } finally {
      likeButton.disabled = false;
    }
  });

  commentButton.addEventListener("click", async () => {
    const form = commentArea.querySelector(".comment-form");
    form.hidden = !form.hidden;
    commentButton.setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) {
      form.querySelector("input").focus();
    }
  });

  shareButton.addEventListener("click", async () => {
    const url = `${window.location.origin}/feed#post-${post.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `A post by ${post.fullName}`, url });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        showFeedStatus("Post link copied to your clipboard.");
      } else {
        showFeedStatus("Sharing is not available in this browser.", true);
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        showFeedStatus("Could not share this post right now.", true);
      }
    }
  });

  return card;
}

function renderPosts(posts, append = false) {
  if (!append) postList.replaceChildren();
  if (posts.length === 0 && !append) {
    const empty = makeElement("div", "feed-card empty-feed");
    empty.append(
      makeElement("span", "empty-feed-icon", "✿"),
      makeElement("h3", "", "Your feed starts here."),
      makeElement("p", "", "Share a photo or a thought, and your community will have something to come back to.")
    );
    postList.append(empty);
    return;
  }

  posts.forEach((post) => postList.append(renderPost(post)));
}

function renderFeed(feed) {
  renderStories(feed.storyUsers);
  renderPosts(feed.posts);
  currentFeedPage = feed.pagination.page;
  feedHasMore = feed.pagination.hasMore;
  loadMorePostsButton.hidden = !feedHasMore;
  renderSuggestedUsers(feed.suggestedUsers);
  renderTrendingTopics(feed.trendingTopics);
  renderPopularPosts(feed.popularPosts);
}

async function loadFeed() {
  currentFeedPage = 1;
  feedHasMore = false;
  loadingMorePosts = false;
  loadMorePostsButton.hidden = true;
  postList.replaceChildren(makeElement("div", "feed-card feed-loading-card", "Loading your feed…"));

  try {
    const [account, feed] = await Promise.all([
      requestJson("/api/auth/me"),
      requestJson("/api/feed?page=1")
    ]);
    csrfToken = account.csrfToken;
    setCurrentUser(account.user);
    renderFeed(feed);
    const postAnchor = window.location.hash.match(/^#post-(\d+)$/);
    if (postAnchor) {
      window.requestAnimationFrame(() => {
        const targetPost = document.getElementById(`post-${postAnchor[1]}`);
        if (targetPost) targetPost.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  } catch (error) {
    if (error.status === 401) {
      window.location.replace("/login.html");
      return;
    }
    postList.replaceChildren(makeElement("div", "feed-card empty-feed is-error", error.message));
  }
}

async function loadOlderPosts() {
  if (!feedHasMore || loadingMorePosts) return;
  loadingMorePosts = true;
  loadMorePostsButton.disabled = true;
  loadMorePostsButton.textContent = "Loading older posts…";
  loadMorePostsButton.classList.remove("is-error");
  try {
    const nextPage = currentFeedPage + 1;
    const result = await requestJson(`/api/feed/posts?page=${nextPage}`);
    renderPosts(result.posts, true);
    currentFeedPage = result.pagination.page;
    feedHasMore = result.pagination.hasMore;
    loadMorePostsButton.hidden = !feedHasMore;
  } catch (error) {
    showFeedStatus(error.message, true);
    loadMorePostsButton.textContent = "Try loading older posts again";
    loadMorePostsButton.classList.add("is-error");
  } finally {
    loadingMorePosts = false;
    loadMorePostsButton.disabled = false;
    if (feedHasMore && !loadMorePostsButton.classList.contains("is-error")) {
      loadMorePostsButton.textContent = "Load older posts";
    }
  }
}

postForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = postForm.elements.body.value.trim();
  const image = imageInput.files[0];

  if (!body && !image) {
    showFeedStatus("Write something or add a photo before sharing.", true);
    return;
  }
  if (image && image.size > 5 * 1024 * 1024) {
    showFeedStatus("Choose an image that is 5 MB or smaller.", true);
    return;
  }
  if (image && !["image/jpeg", "image/png", "image/webp"].includes(image.type)) {
    showFeedStatus("Choose a JPEG, PNG, or WebP image.", true);
    return;
  }

  const formData = new FormData();
  formData.append("body", body);
  if (image) formData.append("image", image);

  const submitButton = postForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  cancelPostButton.disabled = true;
  postForm.elements.body.disabled = true;
  imageInput.disabled = true;
  showFeedStatus("Sharing your post…");

  try {
    await requestJson("/api/posts", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken },
      body: formData
    });
    clearPostDraft();
    showFeedStatus("Your post is live.");
    await loadFeed();
  } catch (error) {
    showFeedStatus(error.message, true);
  } finally {
    submitButton.disabled = false;
    postForm.elements.body.disabled = false;
    imageInput.disabled = false;
    updateCancelButton();
  }
});

postForm.elements.body.addEventListener("input", updateCancelButton);

imageInput.addEventListener("change", () => {
  const file = imageInput.files[0];
  document.querySelector("[data-selected-image]").textContent = file ? file.name : "";
  imagePreview.replaceChildren();
  imagePreview.hidden = !file || !["image/jpeg", "image/png", "image/webp"].includes(file.type);

  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = "";

  if (file && file.size > 5 * 1024 * 1024) {
    showFeedStatus("Choose an image that is 5 MB or smaller.", true);
  } else if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    showFeedStatus("Choose a JPEG, PNG, or WebP image.", true);
  } else {
    showFeedStatus("");
  }

  if (file && ["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    previewUrl = URL.createObjectURL(file);
    const preview = document.createElement("img");
    preview.src = previewUrl;
    preview.alt = "Selected photo preview";
    preview.decoding = "async";
    imagePreview.append(preview);
  }

  updateCancelButton();
});

cancelPostButton.addEventListener("click", async () => {
  const hasDraft = postForm.elements.body.value.trim() || imageInput.files.length > 0;
  if (hasDraft) {
    const confirmed = await window.connectlyUI.confirm({
      title: "Discard this post?",
      message: "Your text and selected image will be cleared.",
      confirmLabel: "Discard post",
      danger: true
    });
    if (!confirmed) return;
  }
  clearPostDraft(true);
});

document.querySelector("[data-refresh-feed]").addEventListener("click", loadFeed);
loadMorePostsButton.addEventListener("click", loadOlderPosts);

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
    window.location.assign("/");
  } catch (error) {
    showFeedStatus(error.message, true);
    button.disabled = false;
  }
});

document.querySelectorAll("[data-coming-soon]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    showFeedStatus(`${link.textContent.trim()} is coming soon.`);
  });
});

document.querySelectorAll("[data-current-year]").forEach((element) => {
  element.textContent = new Date().getFullYear();
});

loadFeed();
