const authForm = document.querySelector("[data-auth-form]");
const formMessage = document.querySelector("[data-form-message]");
let csrfToken;

function showMessage(message, isError) {
  formMessage.textContent = message;
  formMessage.classList.toggle("is-error", isError);
}

async function getCsrfToken() {
  if (csrfToken) {
    return csrfToken;
  }

  const response = await fetch("/api/auth/csrf-token");
  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "Could not start a secure session. Please try again.");
  }

  csrfToken = result.csrfToken;
  return csrfToken;
}

document.querySelectorAll("[data-password-toggle]").forEach((toggle) => {
  toggle.addEventListener("click", () => {
    const passwordInput = document.getElementById(toggle.dataset.passwordToggle);
    const isVisible = passwordInput.type === "text";

    passwordInput.type = isVisible ? "password" : "text";
    toggle.textContent = isVisible ? "Show" : "Hide";
    toggle.setAttribute("aria-label", `${isVisible ? "Show" : "Hide"} ${passwordInput.labels[0].textContent.toLowerCase()}`);
    toggle.setAttribute("aria-pressed", String(!isVisible));
  });
});

const forgotPasswordLink = document.querySelector("[data-forgot-password]");
if (forgotPasswordLink) {
  forgotPasswordLink.addEventListener("click", (event) => {
    event.preventDefault();
    showMessage("Password reset has not been set up yet.", false);
  });
}

if (authForm) {
  const isRegistration = authForm.dataset.authForm === "register";
  const passwordInput = isRegistration ? authForm.elements.password : null;
  const confirmPasswordInput = isRegistration ? authForm.elements.confirmPassword : null;

  if (isRegistration) {
    const validatePasswordMatch = () => {
      const passwordsMatch =
        !confirmPasswordInput.value || passwordInput.value === confirmPasswordInput.value;

      confirmPasswordInput.setCustomValidity(passwordsMatch ? "" : "Passwords do not match.");
    };

    passwordInput.addEventListener("input", validatePasswordMatch);
    confirmPasswordInput.addEventListener("input", validatePasswordMatch);
  }

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (isRegistration) {
      const passwordsMatch = passwordInput.value === confirmPasswordInput.value;
      confirmPasswordInput.setCustomValidity(passwordsMatch ? "" : "Passwords do not match.");
    }

    if (!authForm.reportValidity()) {
      return;
    }

    const submitButton = authForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    authForm.setAttribute("aria-busy", "true");
    showMessage("", false);

    try {
      const token = await getCsrfToken();
      const isRegistration = authForm.dataset.authForm === "register";
      const payload = isRegistration
        ? {
            fullName: authForm.elements.fullName.value,
            username: authForm.elements.username.value,
            email: authForm.elements.email.value,
            password: authForm.elements.password.value
          }
        : {
            email: authForm.elements.email.value,
            password: authForm.elements.password.value,
            rememberMe: authForm.elements.rememberMe.checked
          };

      const response = await fetch(`/api/auth/${isRegistration ? "register" : "login"}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json();

      if (!response.ok) {
        showMessage(result.error || "We couldn't complete your request. Please try again.", true);
        return;
      }

      window.location.assign("/feed");
    } catch (error) {
      showMessage(error.message || "Unable to connect. Please try again.", true);
    } finally {
      submitButton.disabled = false;
      authForm.removeAttribute("aria-busy");
    }
  });
}

document.querySelectorAll("[data-current-year]").forEach((element) => {
  element.textContent = new Date().getFullYear();
});
