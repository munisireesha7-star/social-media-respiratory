const forgotForm = document.getElementById("forgot-form");
const forgotStatus = document.getElementById("forgot-status");

forgotForm.addEventListener("submit", (event) => {
  event.preventDefault();
  forgotStatus.textContent = "Password reset is not connected to an account service yet.";
});
