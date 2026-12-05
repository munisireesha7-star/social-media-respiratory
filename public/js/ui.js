(() => {
  const createElement = (tagName, className, text) => {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };

  const dialog = document.createElement("dialog");
  dialog.className = "connectly-dialog";
  dialog.setAttribute("aria-labelledby", "connectly-dialog-title");
  dialog.setAttribute("aria-describedby", "connectly-dialog-message");

  const icon = createElement("span", "connectly-dialog-icon", "!");
  icon.setAttribute("aria-hidden", "true");
  const title = createElement("h2", "", "Please confirm");
  title.id = "connectly-dialog-title";
  const message = createElement("p", "", "");
  message.id = "connectly-dialog-message";
  const cancelButton = createElement("button", "button button-secondary", "Cancel");
  cancelButton.type = "button";
  const confirmButton = createElement("button", "button", "Continue");
  confirmButton.type = "button";
  const actions = createElement("div", "connectly-dialog-actions");
  actions.append(cancelButton, confirmButton);
  dialog.append(icon, title, message, actions);
  document.body.append(dialog);

  cancelButton.addEventListener("click", () => dialog.close("cancel"));
  confirmButton.addEventListener("click", () => dialog.close("confirm"));
  dialog.addEventListener("cancel", () => {
    dialog.returnValue = "cancel";
  });

  let resolveConfirmation;
  dialog.addEventListener("close", () => {
    if (resolveConfirmation) {
      resolveConfirmation(dialog.returnValue === "confirm");
      resolveConfirmation = null;
    }
  });

  window.connectlyUI = {
    confirm(options = {}) {
      const settings = typeof options === "string" ? { message: options } : options;
      title.textContent = settings.title || "Please confirm";
      message.textContent = settings.message || "Would you like to continue?";
      cancelButton.textContent = settings.cancelLabel || "Cancel";
      confirmButton.textContent = settings.confirmLabel || "Continue";
      confirmButton.classList.toggle("is-danger", settings.danger === true);
      dialog.returnValue = "";

      if (typeof dialog.showModal !== "function") {
        return Promise.resolve(window.confirm(settings.message || "Would you like to continue?"));
      }

      return new Promise((resolve) => {
        resolveConfirmation = resolve;
        dialog.showModal();
        cancelButton.focus();
      });
    }
  };
})();
