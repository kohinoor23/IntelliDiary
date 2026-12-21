import { showError } from "../shared/errors.js";
import { api, entryTypeNames, formatEntryDate, renderAreaTags } from "../shared/entry-api.js?v=areas";

const list = document.getElementById("recent-entry-list");
const status = document.getElementById("recent-entry-status");
const greeting = document.getElementById("dashboard-greeting");

function greetingName() {
  return (localStorage.getItem("id_name") || "").trim();
}

function renderGreeting(name) {
  const hour = new Date().getHours();
  const timeOfDay = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  greeting.textContent = name ? `Good ${timeOfDay}, ${name}.` : `Good ${timeOfDay}.`;
}

async function updateGreeting() {
  renderGreeting(greetingName());
  try {
    const profile = await api("/api/auth/me");
    if (profile.first_name) {
      localStorage.setItem("id_name", profile.first_name);
    } else {
      localStorage.removeItem("id_name");
    }
    renderGreeting(profile.first_name);
  } catch {
    // Keep the locally saved greeting if the profile request fails.
  }
}

async function loadRecentEntries() {
  try {
    let areaWarning = "";
    const [entries, areas] = await Promise.all([
      api("/api/entries"),
      api("/api/areas").catch(error => {
        areaWarning = `Could not load areas. ${error.message}`;
        return [];
      })
    ]);
    const areasById = new Map(areas.map(area => [area.id, area]));
    status.textContent = entries.length ? "" : "No entries yet.";
    if (areaWarning) showError(areaWarning);
    list.replaceChildren();

    for (const entry of entries.slice(0, 5)) {
      const row = list.insertRow();
      const link = document.createElement("a");
      link.className = "entry-name";
      link.href = `/entries?id=${encodeURIComponent(entry.id)}`;
      const icon = document.createElement("img");
      icon.src = "/frontend/icons/file-text.svg";
      icon.alt = "";
      link.append(icon, entry.title);
      row.insertCell().append(link);

      const tag = document.createElement("span");
      tag.className = "area-tag";
      tag.textContent = entryTypeNames[entry.entry_type];
      row.insertCell().append(tag);
      const areaTags = document.createElement("div");
      areaTags.className = "entry-area-tags";
      renderAreaTags(areaTags, entry.area_ids, areasById);
      row.insertCell().append(areaTags);
      const words = (entry.content.match(/\S+/g) || []).length;
      row.insertCell().textContent = `${words} ${words === 1 ? "word" : "words"}`;
      row.insertCell().textContent = formatEntryDate(entry.updated_at, true);
    }
  } catch (error) {
    list.replaceChildren();
    showError(`Could not load recent entries. ${error.message}`, status);
  }
}

window.addEventListener("pageshow", loadRecentEntries);
window.addEventListener("pageshow", updateGreeting);
