export function showError(message, status) {
  if (status) status.textContent = "";
  window.alert(message);
}

const validationMessages = new Set();

document.addEventListener("invalid", event => {
  event.preventDefault();
  const firstInvalid = validationMessages.size === 0;
  validationMessages.add(event.target.validationMessage);
  if (firstInvalid) {
    queueMicrotask(() => {
      showError([...validationMessages].join("\n"));
      validationMessages.clear();
      event.target.focus();
    });
  }
}, true);
