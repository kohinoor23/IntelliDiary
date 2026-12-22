import { showError } from "../shared/errors.js";
import { api, formatEntryDate } from "../shared/entry-api.js";

const list = document.getElementById("entry-list");
const status = document.getElementById("entry-list-status");

document.title = "Drafts · IntelliDiary";
document.querySelector('.sidebar-nav a[href="/entries"]').removeAttribute("aria-current");
document.querySelector('.sidebar-nav a[href="/entries?drafts=1"]').setAttribute("aria-current", "page");
document.getElementById("entries-heading").textContent = "Drafts";
document.getElementById("entries-description").textContent = "Continue writing your unfinished entries.";
document.getElementById("entry-filters").remove();
document.querySelector(".entries-area-filter").remove();
document.getElementById("entries-divider").remove();
document.querySelector(".entry-detail").remove();
document.querySelector(".entries-workspace").classList.add("drafts-workspace");

function renderDraft(draft) {
  const row = document.createElement("div");
  row.className = "draft-list-row";
  const card = document.createElement("button");
  card.type = "button";
  card.className = "entry-list-card";
  const icon = document.createElement("span");
  icon.className = "entry-list-icon";
  const image = document.createElement("img");
  image.src = "/frontend/icons/drafts.svg";
  image.alt = "";
  icon.append(image);
  const copy = document.createElement("span");
  copy.className = "entry-list-copy";
  const title = document.createElement("strong");
  title.textContent = draft.title.trim() || "Untitled";
  const updated = document.createElement("span");
  updated.className = "entry-meta";
  updated.textContent = `Updated ${formatEntryDate(draft.updated_at, true)}`;
  copy.append(title, updated);
  card.append(icon, copy);
  card.addEventListener("click", () => {
    window.location.href = `/entries/new?draft_id=${encodeURIComponent(draft.id)}`;
  });

  const menu = document.createElement("details");
  menu.className = "entries-menu";
  const summary = document.createElement("summary");
  summary.textContent = "···";
  summary.setAttribute("aria-label", `More actions for ${title.textContent}`);
  const actions = document.createElement("div");
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Delete";
  remove.setAttribute("aria-label", `Delete draft: ${title.textContent}`);
  remove.addEventListener("click", async () => {
    menu.open = false;
    if (!window.confirm("Delete this draft?")) return;
    remove.disabled = card.disabled = true;
    try {
      await api(`/api/drafts/${encodeURIComponent(draft.id)}`, { method: "DELETE" });
      row.remove();
      status.textContent = list.children.length ? "" : "No drafts to show.";
    } catch (error) {
      showError(`Could not delete draft. ${error.message}`, status);
      remove.disabled = card.disabled = false;
    }
  });
  actions.append(remove);
  menu.append(summary, actions);
  row.append(card, menu);
  list.append(row);
}

async function loadDrafts() {
  status.textContent = "Loading drafts…";
  try {
    const drafts = await api("/api/drafts");
    status.textContent = drafts.length ? "" : "No drafts to show.";
    for (const draft of drafts) renderDraft(draft);
  } catch (error) {
    showError(`Could not load drafts. ${error.message}`, status);
  }
}

loadDrafts();
