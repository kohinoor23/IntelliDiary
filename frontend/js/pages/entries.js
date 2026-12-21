import { showError } from "../shared/errors.js";
import { api, entryTypeNames, formatEntryDate, formatSearchScores, renderAreaTags } from "../shared/entry-api.js?v=search-scores";

const list = document.getElementById("entry-list");
const listStatus = document.getElementById("entry-list-status");
const detailStatus = document.getElementById("entry-detail-status");
const record = document.getElementById("entry-record");
const filters = document.querySelectorAll("[data-filter]");
const changeTypeButton = document.getElementById("change-entry-type");
const extractButton = document.getElementById("extract-entry");
const workspace = document.querySelector(".entries-workspace");
const divider = document.getElementById("entries-divider");
const params = new URLSearchParams(window.location.search);
const searchQuery = params.get("q")?.trim() || "";
const areaFilter = document.getElementById("area-filter");
const areaFilterStatus = document.getElementById("area-filter-status");
const writeAreaEntry = document.getElementById("write-area-entry");
let areasById = new Map();

const minListWidth = Number(divider.getAttribute("aria-valuemin"));
const maxListWidth = Number(divider.getAttribute("aria-valuemax"));
let listWidth = Number(divider.getAttribute("aria-valuenow"));

function setListWidth(percent) {
  listWidth = Math.min(maxListWidth, Math.max(minListWidth, Math.round(percent)));
  workspace.style.setProperty("--entries-list-width", `${listWidth}%`);
  divider.setAttribute("aria-valuenow", String(listWidth));
}

divider.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  divider.focus();
  divider.setPointerCapture(event.pointerId);
});

divider.addEventListener("pointermove", event => {
  if (!divider.hasPointerCapture(event.pointerId)) return;
  const bounds = workspace.getBoundingClientRect();
  const offset = event.clientX - bounds.left - divider.offsetWidth / 2;
  setListWidth(offset / bounds.width * 100);
});

divider.addEventListener("keydown", event => {
  const widths = {
    ArrowLeft: listWidth - 2,
    ArrowRight: listWidth + 2,
    Home: minListWidth,
    End: maxListWidth
  };
  if (!Object.hasOwn(widths, event.key)) return;
  event.preventDefault();
  setListWidth(widths[event.key]);
});

if (searchQuery) {
  document.querySelector(".search input").value = searchQuery;
  document.getElementById("entry-search-summary").hidden = false;
  document.getElementById("entry-search-query").textContent = `Results for “${searchQuery}”`;
}

let entries = [];
const searchResultsByEntry = new Map();
let filter = "";
let selectedId = null;
let selected = null;
let selectionVersion = 0;
let saving = false;

function entryPath(id) {
  return `/api/entries/${encodeURIComponent(id)}`;
}

function addText(parent, tag, value, className) {
  const part = document.createElement(tag);
  part.textContent = value;
  if (className) part.className = className;
  parent.append(part);
  return part;
}

function filteredEntries() {
  return entries.filter(entry => matchesArea(entry) && (!filter || entry.entry_type === filter));
}

function matchesArea(entry) {
  return !areaFilter.value || entry.area_ids.includes(Number(areaFilter.value));
}

function renderList() {
  const currentArea = areasById.get(Number(areaFilter.value));
  document.getElementById("entries-heading").textContent = currentArea?.name || "All entries";
  document.getElementById("entries-description").textContent = currentArea?.description || "A long-form space for ideas, learning and evolving thoughts.";
  writeAreaEntry.hidden = !currentArea;
  if (currentArea) writeAreaEntry.href = `/entries/new?area_id=${currentArea.id}`;
  document.getElementById("clear-entry-search").href = currentArea ? `/entries?area_id=${currentArea.id}` : "/entries";
  for (const button of filters) {
    const type = button.dataset.filter;
    const count = entries.filter(entry => matchesArea(entry) && (!type || entry.entry_type === type)).length;
    button.textContent = `${entryTypeNames[type] || "All"} (${count})`;
    button.setAttribute("aria-pressed", String(type === filter));
  }

  const visible = filteredEntries();
  list.replaceChildren();
  if (searchQuery) {
    listStatus.textContent = visible.length
      ? `${visible.length} ${visible.length === 1 ? "result" : "results"}`
      : "No matching entries. 0 results.";
  } else {
    listStatus.textContent = visible.length ? "" : "No entries to show.";
  }

  for (const entry of visible) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "entry-list-card";
    card.dataset.entryId = entry.id;
    if (entry.id === selectedId) card.setAttribute("aria-current", "true");

    const mark = addText(card, "span", "", "entry-list-icon");
    mark.setAttribute("aria-hidden", "true");
    if (entry.entry_type === "recurring") {
      mark.textContent = "↻";
    } else {
      const icon = document.createElement("img");
      icon.src = "/frontend/icons/file-text.svg";
      icon.alt = "";
      mark.append(icon);
    }

    const copy = addText(card, "span", "", "entry-list-copy");
    addText(copy, "strong", entry.title);
    addText(copy, "span", entry.content.trim() || "No content", "entry-list-preview");
    renderAreaTags(addText(copy, "span", "", "entry-area-tags"), entry.area_ids, areasById);
    const match = searchQuery ? searchResultsByEntry.get(entry.id) : undefined;
    const updated = `Updated ${formatEntryDate(entry.updated_at)}`;
    const score = match ? ` · ${formatSearchScores(match)}` : "";
    addText(copy, "span", updated + score, "entry-meta");
    addText(card, "span", entryTypeNames[entry.entry_type], "entry-type-tag");
    list.append(card);
  }
}

function renderDetail(entry) {
  record.hidden = false;
  document.getElementById("record-type").textContent = `${entryTypeNames[entry.entry_type]} entry`;
  document.getElementById("record-title").textContent = entry.title;
  renderAreaTags(document.getElementById("record-areas"), entry.area_ids, areasById);
  const dates = [
    `Created ${formatEntryDate(entry.created_at)}`,
    `Updated ${formatEntryDate(entry.updated_at)}`
  ];
  if (entry.entry_date) dates.push(`Entry date ${formatEntryDate(entry.entry_date)}`);
  document.getElementById("record-dates").textContent = dates.join(" · ");
  document.getElementById("record-content").textContent = entry.content || "No content";
  changeTypeButton.textContent = entry.entry_type === "one_time" ? "Change to recurring" : "Change to one-time";
}

async function selectEntry(id) {
  const version = ++selectionVersion;
  selectedId = id;
  selected = null;
  record.hidden = true;
  renderList();
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("id", id);
  else url.searchParams.delete("id");
  window.history.replaceState(null, "", url);
  detailStatus.textContent = id ? "Loading entry…" : searchQuery ? "" : "Select or create an entry.";
  if (!id) return;

  try {
    const entry = await api(entryPath(id));
    if (version !== selectionVersion) return;
    selected = entry;
    detailStatus.textContent = "";
    renderDetail(entry);
  } catch (error) {
    if (version === selectionVersion) showError(`Could not load entry. ${error.message}`, detailStatus);
  }
}

function showUpdatedEntry(entry) {
  entries = entries.map(item => item.id === entry.id ? entry : item);
  if (!searchQuery) entries.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  if (filter && entry.entry_type !== filter) filter = "";
  selected = entry;
  renderList();
  renderDetail(entry);
}

async function mutate(operation, { deleting = false } = {}) {
  if (saving) return;
  saving = true;
  workspace.inert = true;
  detailStatus.textContent = "Saving…";
  try {
    const entry = await operation();
    if (deleting) {
      entries = entries.filter(item => item.id !== selectedId);
      await selectEntry(filteredEntries()[0]?.id || null);
    } else {
      showUpdatedEntry(entry);
      detailStatus.textContent = "";
    }
  } catch (error) {
    showError(`Could not save changes. ${error.message}`, detailStatus);
  } finally {
    saving = false;
    workspace.inert = false;
  }
}


document.addEventListener("click", event => {
  for (const menu of workspace.querySelectorAll(".entries-menu[open]")) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});

workspace.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const menu = event.target.closest(".entries-menu[open]");
  if (menu) {
    menu.open = false;
    menu.querySelector("summary").focus();
  }
});

document.getElementById("edit-entry").addEventListener("click", () => {
  const editorParams = new URLSearchParams({ id: selected.id });
  if (searchQuery) editorParams.set("q", searchQuery);
  if (areaFilter.value) editorParams.set("area_id", areaFilter.value);
  window.location.assign(`/entries/new?${editorParams}`);
});

extractButton.addEventListener("click", async () => {
  if (!selected || saving || extractButton.disabled) return;
  const entry = selected;
  const text = entry.content.trim();
  if (!text) {
    detailStatus.textContent = "Add some content to this entry before extracting liked items.";
    return;
  }

  extractButton.disabled = true;
  extractButton.textContent = "Sharing…";
  detailStatus.textContent = "Extracting liked items…";
  try {
    await api("/api/entries/extract", {
      method: "POST",
      body: JSON.stringify({ entry_id: entry.id, entry_date: entry.entry_date, text })
    });
    detailStatus.textContent = "";
    window.location.assign("/likes");
  } catch (error) {
    showError(`Could not extract liked items. ${error.message}`, detailStatus);
  } finally {
    extractButton.disabled = false;
    extractButton.textContent = "Share with IntelliDiary";
  }
});

changeTypeButton.addEventListener("click", () => {
  changeTypeButton.closest("details").open = false;
  const entry_type = selected.entry_type === "one_time" ? "recurring" : "one_time";
  mutate(() => api(entryPath(selected.id), { method: "PATCH", body: JSON.stringify({ entry_type }) }));
});

document.getElementById("delete-entry").addEventListener("click", event => {
  event.currentTarget.closest("details").open = false;
  if (!window.confirm("Delete this entry and all its contributions?")) return;
  mutate(() => api(entryPath(selected.id), { method: "DELETE" }), { deleting: true });
});

list.addEventListener("click", async event => {
  const card = event.target.closest("[data-entry-id]");
  if (!card) return;
  await selectEntry(card.dataset.entryId);
  if (selected?.id === card.dataset.entryId && window.matchMedia("(max-width: 1050px)").matches) {
    record.scrollIntoView({ block: "start" });
  }
});

areaFilter.addEventListener("change", () => {
  areaFilterStatus.textContent = "";
  const url = new URL(window.location.href);
  if (areaFilter.value) url.searchParams.set("area_id", areaFilter.value);
  else url.searchParams.delete("area_id");
  window.history.replaceState(null, "", url);
  const visible = filteredEntries();
  if (visible.some(entry => entry.id === selectedId)) renderList();
  else selectEntry(visible[0]?.id || null);
});

for (const button of filters) {
  button.addEventListener("click", () => {
    filter = button.dataset.filter;
    const visible = filteredEntries();
    if (visible.some(entry => entry.id === selectedId)) renderList();
    else selectEntry(visible[0]?.id || null);
  });
}

async function loadEntries() {
  for (const button of filters) button.disabled = true;
  areaFilter.disabled = true;
  const currentParams = new URLSearchParams(window.location.search);
  try {
    const areas = await api("/api/areas");
    areasById = new Map(areas.map(area => [area.id, area]));
    areaFilter.replaceChildren(new Option("All areas", ""));
    for (const area of areas) areaFilter.add(new Option(area.name, area.id));
    const requestedArea = currentParams.get("area_id");
    areaFilter.value = areasById.has(Number(requestedArea)) ? requestedArea : "";
    areaFilterStatus.textContent = "";
    if (requestedArea && !areaFilter.value) showError("This area is no longer available.");
  } catch (error) {
    showError(`Could not load areas. ${error.message}`, areaFilterStatus);
  }
  if (searchQuery) listStatus.textContent = "Searching entries…";
  try {
    if (searchQuery) {
      const query = new URLSearchParams({ q: searchQuery, limit: "10" });
      const [matches, allEntries] = await Promise.all([
        api(`/api/entries/search?${query}`),
        api("/api/entries")
      ]);
      const entriesById = new Map(allEntries.map(entry => [entry.id, entry]));
      searchResultsByEntry.clear();
      for (const match of matches) searchResultsByEntry.set(match.id, match);
      entries = matches.map(match => entriesById.get(match.id)).filter(Boolean);
    } else {
      entries = await api("/api/entries");
    }
    const id = currentParams.get("id");
    const visible = filteredEntries();
    const requestedEntry = visible.some(entry => entry.id === id) ? id : null;
    await selectEntry(requestedEntry || visible[0]?.id || null);
  } catch (error) {
    showError(searchQuery
      ? `Could not search entries. ${error.message}`
      : `Could not load entries. ${error.message}`, listStatus);
  } finally {
    for (const button of filters) button.disabled = !entries.length;
    areaFilter.disabled = !areasById.size;
  }
}

loadEntries();
window.addEventListener("pageshow", event => {
  if (event.persisted) loadEntries();
});
