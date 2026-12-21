import { showError } from "./errors.js";
import { api } from "./entry-api.js";

const collapseButton = document.querySelector(".sidebar-collapse");
const layout = collapseButton.closest(".app-layout");
const label = collapseButton.querySelector("span");
const storageKey = "intellidiary-sidebar-collapsed";

for (const item of layout.querySelectorAll(".brand, .sidebar-nav a, .sidebar-new-entry, .sidebar-footer a")) {
  item.title = item.getAttribute("aria-label") || item.textContent.trim();
}

function setCollapsed(collapsed) {
  layout.classList.toggle("sidebar-collapsed", collapsed);
  label.textContent = collapsed ? "Expand" : "Collapse";
  collapseButton.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
  collapseButton.setAttribute("aria-expanded", String(!collapsed));
}

const drawer = document.querySelector("#dashboard-menu");
const mobile = window.matchMedia("(max-width: 700px)");
const compact = window.matchMedia("(width < 1024px)");

if (drawer) {
  const sidebar = layout.querySelector(".sidebar");
  const toggle = layout.querySelector(".menu-toggle");

  // Keep one navigation tree and restore the desktop preference after resizing.
  function updateNavigation() {
    drawer.close();
    if (mobile.matches) {
      setCollapsed(false);
      drawer.append(sidebar);
    } else {
      drawer.after(sidebar);
      setCollapsed(compact.matches || sessionStorage.getItem(storageKey) === "true");
    }
  }

  toggle.addEventListener("click", () => drawer.showModal());
  drawer.querySelector(".menu-close").addEventListener("click", () => drawer.close());
  drawer.addEventListener("click", event => {
    if (event.target === drawer) drawer.close();
  });
  mobile.addEventListener("change", updateNavigation);
  compact.addEventListener("change", updateNavigation);
  updateNavigation();
} else {
  setCollapsed(sessionStorage.getItem(storageKey) === "true");
}

collapseButton.addEventListener("click", () => {
  const collapsed = !layout.classList.contains("sidebar-collapsed");
  setCollapsed(collapsed);
  if (!drawer || !compact.matches) {
    sessionStorage.setItem(storageKey, String(collapsed));
  }
});

collapseButton.disabled = false;

const settingsDialog = document.createElement("dialog");
settingsDialog.className = "feedback-dialog settings-dialog";
settingsDialog.setAttribute("aria-labelledby", "settings-heading");
settingsDialog.innerHTML = `
  <h2 id="settings-heading">Settings</h2>
  <form method="dialog">
    <div class="tutorial-setting">
      <label for="tutorial-mode">Tutorial mode</label>
      <input id="tutorial-mode" type="checkbox" role="switch" data-tutorial-toggle aria-describedby="tutorial-help">
      <p id="tutorial-help">Hover over a button or focus it with your keyboard to see what it does.</p>
    </div>
    <div class="feedback-actions"><button type="submit">Done</button></div>
  </form>
`;
document.body.append(settingsDialog);
layout.querySelector(".sidebar-settings").addEventListener("click", () => settingsDialog.showModal());

const feedbackButton = document.createElement("button");
feedbackButton.type = "button";
feedbackButton.className = "sidebar-feedback";
feedbackButton.title = "Send Feedback";
feedbackButton.setAttribute("aria-label", "Send Feedback");
feedbackButton.setAttribute("aria-haspopup", "dialog");
feedbackButton.innerHTML = `
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/></svg>
  <span>Send Feedback</span>
`;
layout.querySelector(".sidebar-footer").append(feedbackButton);

const feedbackDialog = document.createElement("dialog");
feedbackDialog.className = "feedback-dialog send-feedback-dialog";
feedbackDialog.setAttribute("aria-labelledby", "feedback-heading");
feedbackDialog.innerHTML = `
  <h2 id="feedback-heading">Send Feedback</h2>
  <form class="feedback-form">
    <label for="feedback-content">What’s on your mind?</label>
    <textarea id="feedback-content" rows="5" placeholder="Share an idea or tell us what went wrong…" required autofocus></textarea>
    <p class="feedback-error" role="alert"></p>
    <div class="feedback-actions">
      <button type="button">Cancel</button>
      <button type="submit">Send Feedback</button>
    </div>
  </form>
`;

const feedbackNotice = document.createElement("div");
feedbackNotice.className = "feedback-notice";
feedbackNotice.setAttribute("role", "status");
document.body.append(feedbackDialog, feedbackNotice);

const feedbackForm = feedbackDialog.querySelector("form");
const feedbackInput = feedbackDialog.querySelector("textarea");
const feedbackError = feedbackDialog.querySelector(".feedback-error");
const feedbackCancel = feedbackDialog.querySelector('button[type="button"]');
const feedbackSend = feedbackDialog.querySelector('button[type="submit"]');
let noticeTimeout;

feedbackButton.addEventListener("click", () => feedbackDialog.showModal());
feedbackCancel.addEventListener("click", () => feedbackDialog.close());
feedbackDialog.addEventListener("cancel", event => {
  if (feedbackSend.disabled) event.preventDefault();
});
feedbackDialog.addEventListener("close", () => {
  feedbackForm.reset();
  feedbackError.textContent = "";
});

feedbackForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (feedbackSend.disabled) return;

  const content = feedbackInput.value.trim();
  if (!content) {
    showError("Please enter your feedback.", feedbackError);
    return;
  }

  feedbackError.textContent = "";
  feedbackSend.disabled = feedbackCancel.disabled = feedbackInput.disabled = true;
  feedbackSend.textContent = "Sending…";
  try {
    await api("/api/feedback", {
      method: "POST",
      body: JSON.stringify({ content })
    });
    feedbackDialog.close();
    feedbackNotice.textContent = "Thank you for your feedback!";
    clearTimeout(noticeTimeout);
    noticeTimeout = setTimeout(() => { feedbackNotice.textContent = ""; }, 4000);
  } catch (error) {
    showError(error.message, feedbackError);
  } finally {
    feedbackSend.disabled = feedbackCancel.disabled = feedbackInput.disabled = false;
    feedbackSend.textContent = "Send Feedback";
  }
});
