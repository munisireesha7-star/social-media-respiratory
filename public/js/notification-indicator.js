async function updateUnreadIndicators() {
  const notificationIndicators = document.querySelectorAll("[data-notification-count]");
  const messageIndicators = document.querySelectorAll("[data-message-count]");
  if (notificationIndicators.length === 0 && messageIndicators.length === 0) return;

  try {
    const [notificationResponse, messageResponse] = await Promise.all([
      fetch("/api/notifications/unread-count", { cache: "no-store" }),
      fetch("/api/messages/unread-count", { cache: "no-store" })
    ]);
    const [notificationResult, messageResult] = await Promise.all([
      notificationResponse.json(),
      messageResponse.json()
    ]);
    if (!notificationResponse.ok || !messageResponse.ok) {
      throw new Error(
        notificationResult.error ||
        messageResult.error ||
        "Could not load unread counts."
      );
    }

    notificationIndicators.forEach((indicator) => {
      const count = Number(notificationResult.unreadCount);
      indicator.textContent = count > 99 ? "99+" : String(count);
      indicator.hidden = count === 0;
      indicator.parentElement.setAttribute(
        "aria-label",
        count === 0 ? "Notifications" : `Notifications, ${count} unread`
      );
    });
    messageIndicators.forEach((indicator) => {
      const count = Number(messageResult.unreadCount);
      indicator.textContent = count > 99 ? "99+" : String(count);
      indicator.hidden = count === 0;
      indicator.parentElement.setAttribute(
        "aria-label",
        count === 0 ? "Messages" : `Messages, ${count} unread`
      );
    });
  } catch (error) {
    console.error("Could not update unread indicators:", error);
  }
}

updateUnreadIndicators();
window.setInterval(updateUnreadIndicators, 30000);
window.addEventListener("connectly:unread-updated", updateUnreadIndicators);
