const signInView = document.getElementById("sign-in-view");
const signUpView = document.getElementById("sign-up-view");
const backButton = document.getElementById("back-button");
const views = {
  "sign-in": signInView,
  "sign-up": signUpView
};
let activeView = "sign-in";

function showView(nextName) {
  if (!views[nextName] || nextName === activeView) {
    return;
  }

  const outgoingView = views[activeView];
  const incomingView = views[nextName];
  outgoingView.hidden = true;
  outgoingView.inert = true;
  outgoingView.setAttribute("aria-hidden", "true");
  incomingView.hidden = false;
  incomingView.inert = false;
  incomingView.setAttribute("aria-hidden", "false");
  incomingView.classList.remove("is-entering");
  void incomingView.offsetWidth;
  incomingView.classList.add("is-entering");
  activeView = nextName;

  const firstInput = incomingView.querySelector("input");
  if (firstInput) {
    firstInput.focus({ preventScroll: true });
  }
}

document.querySelectorAll("[data-show-view]").forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.showView));
});

backButton.addEventListener("click", () => {
  if (activeView === "sign-up") {
    showView("sign-in");
  } else if (window.history.length > 1) {
    window.history.back();
  }
});

document.querySelectorAll("[data-password-toggle]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.passwordToggle);
    const showing = input.type === "password";
    input.type = showing ? "text" : "password";
    button.textContent = showing ? "Hide" : "Show";
    button.setAttribute("aria-pressed", String(showing));
  });
});

const createPassword = document.getElementById("create-password");
const confirmPassword = document.getElementById("confirm-password");
const validatePasswordMatch = () => {
  confirmPassword.setCustomValidity(
    confirmPassword.value && confirmPassword.value !== createPassword.value
      ? "Passwords do not match."
      : ""
  );
};

createPassword.addEventListener("input", validatePasswordMatch);
confirmPassword.addEventListener("input", validatePasswordMatch);

document.getElementById("sign-in-form").addEventListener("submit", (event) => {
  event.preventDefault();
  document.getElementById("sign-in-status").textContent =
    "Closeby sign-in is not connected to an account service yet.";
});

document.getElementById("sign-up-form").addEventListener("submit", (event) => {
  event.preventDefault();
  validatePasswordMatch();
  if (!confirmPassword.reportValidity()) {
    return;
  }
  document.getElementById("sign-up-status").textContent =
    "Closeby sign-up is not connected to an account service yet.";
});

document.querySelectorAll("[data-provider]").forEach((button) => {
  button.addEventListener("click", () => {
    document.getElementById("sign-in-status").textContent =
      `${button.dataset.provider} sign-in is not connected yet.`;
  });
});

if (window.location.hash === "#sign-up") {
  window.location.replace("/register.html");
}
