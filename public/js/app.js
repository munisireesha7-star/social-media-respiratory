document.querySelectorAll("[data-current-year]").forEach((element) => {
  element.textContent = new Date().getFullYear();
});

const accountNavigation = document.querySelector("[data-account-navigation]");

if (accountNavigation) {
  fetch("/api/auth/me")
    .then(async (response) => (response.ok ? response.json() : null))
    .then((result) => {
      if (!result) {
        return;
      }

      accountNavigation.replaceChildren();

      const greeting = document.createElement("span");
      greeting.className = "account-greeting";
      greeting.textContent = `Hi, ${result.user.fullName}`;

      const profileLink = document.createElement("a");
      profileLink.className = "text-link";
      profileLink.href = "/profile";
      profileLink.textContent = "Your profile";

      const logoutButton = document.createElement("button");
      logoutButton.className = "text-link logout-button";
      logoutButton.type = "button";
      logoutButton.textContent = "Log out";
      logoutButton.addEventListener("click", async () => {
        const confirmed = await window.connectlyUI.confirm({
          title: "Log out of Connectly?",
          message: "You can sign back in whenever you’re ready.",
          confirmLabel: "Log out"
        });
        if (!confirmed) return;

        logoutButton.disabled = true;
        try {
          const response = await fetch("/api/auth/logout", {
            method: "POST",
            headers: { "X-CSRF-Token": result.csrfToken }
          });
          if (!response.ok) {
            throw new Error("Could not log out. Please try again.");
          }
          window.location.reload();
        } catch (error) {
          logoutButton.disabled = false;
          logoutButton.textContent = error.message;
        }
      });

      accountNavigation.append(greeting, profileLink, logoutButton);
    })
    .catch((error) => {
      console.error("Could not load Connectly account status:", error);
    });
}
