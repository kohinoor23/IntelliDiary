import { showError } from "../shared/errors.js";
import { api } from "../shared/entry-api.js?v=areas";

const icons = new Map([
  ["Wellbeing", "M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z"],
  ["Health", "M6 5v14m12-14v14M3 8v8m18-8v8M6 12h12"],
  ["Work", "M4 15V5h16v10M4 15l-2 4h20l-2-4H4m6 2h4"],
  ["Learning", "M12 6C9 3 5 3 2 4v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2Zm0 0v15"],
  ["Relationships", "M12 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM2 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2m1-16a3 3 0 0 1 0 6m5 10v-2a4 4 0 0 0-3-3.9"],
  ["Personal Growth", "M12 22v-9m0 1C6 14 2 11 2 5c6 0 10 3 10 9Zm0 0c0-7 4-11 10-11 0 7-4 11-10 11Z"],
  ["Life & Planning", "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-6-4-2.5 5.5L8 16l2.5-5.5L16 8Z"],
  ["Ramblings", "M4 4h16v12H9l-5 4V4Zm4 4h8m-8 4h5"],
]);
const tagIcon = "M3 3h9l9 9-9 9-9-9V3Zm4 4h.01";
const plusIcon = "M12 5v14M5 12h14";

const list = document.getElementById("area-list");
const manageButton = document.getElementById("manage-areas");
const instructions = document.getElementById("areas-instructions");
const status = document.getElementById("areas-status");
const dialog = document.getElementById("area-dialog");
const form = document.getElementById("area-form");
const nameInput = document.getElementById("area-name");
const descriptionInput = document.getElementById("area-description");
const errorStatus = document.getElementById("area-error");
const saveButton = document.getElementById("save-area");
const removeButton = document.getElementById("remove-area");
const cancelButton = document.getElementById("cancel-area");

let areas = [];
let managing = false;
let editingArea = null;

function openAreaDialog(area = null) {
  editingArea = area;
  document.getElementById("area-dialog-heading").textContent = area ? "Edit area" : "Add area";
  nameInput.value = area?.name || "";
  descriptionInput.value = area?.description || "";
  removeButton.hidden = !area;
  errorStatus.textContent = "";
  dialog.showModal();
}

function createAreaCard(area = null) {
  const item = document.createElement("li");
  const card = document.createElement(area && !managing ? "a" : "button");
  card.className = "area-card";
  if (area && !managing) {
    card.href = `/entries?area_id=${area.id}`;
  } else {
    card.type = "button";
    card.addEventListener("click", () => openAreaDialog(area));
  }

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", area ? (icons.get(area.name) || tagIcon) : plusIcon);
  svg.append(path);

  const copy = document.createElement("span");
  copy.className = "area-card-copy";
  const title = document.createElement("span");
  title.className = "area-card-title";
  title.textContent = area?.name || "Add area";
  const description = document.createElement("span");
  description.className = "area-card-description";
  description.textContent = area ? area.description : "Create a personal area";
  copy.append(title, description);
  card.append(svg, copy);
  item.append(card);
  return item;
}

function renderAreas() {
  list.replaceChildren(...areas.map(area => createAreaCard(area)), createAreaCard());
  manageButton.textContent = managing ? "Done" : "Manage areas";
  manageButton.setAttribute("aria-pressed", String(managing));
  instructions.textContent = managing
    ? "Select an area to edit its name, description or remove it."
    : "Choose an area to browse its entries or start writing.";
  status.textContent = "";
}

async function loadAreas() {
  manageButton.disabled = true;
  try {
    areas = await api("/api/areas");
    renderAreas();
    manageButton.disabled = false;
  } catch (error) {
    showError(`Could not load areas. ${error.message}`, status);
  }
}

function setBusy(busy) {
  for (const control of [saveButton, removeButton, cancelButton, nameInput, descriptionInput]) {
    control.disabled = busy;
  }
}

manageButton.addEventListener("click", () => {
  managing = !managing;
  renderAreas();
});
cancelButton.addEventListener("click", () => dialog.close());
dialog.addEventListener("cancel", event => {
  if (saveButton.disabled) event.preventDefault();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (saveButton.disabled) return;
  const name = nameInput.value.trim();
  if (!name) {
    showError("Enter an area name.", errorStatus);
    nameInput.focus();
    return;
  }
  setBusy(true);
  errorStatus.textContent = "";
  try {
    const area = await api(editingArea ? `/api/areas/${editingArea.id}` : "/api/areas", {
      method: editingArea ? "PATCH" : "POST",
      body: JSON.stringify({ name, description: descriptionInput.value.trim() })
    });
    if (editingArea) areas = areas.map(item => item.id === area.id ? area : item);
    else areas.push(area);
    dialog.close();
    renderAreas();
  } catch (error) {
    showError(error.message, errorStatus);
  } finally {
    setBusy(false);
  }
});

removeButton.addEventListener("click", async () => {
  if (!editingArea || saveButton.disabled) return;
  if (!window.confirm(`Remove ${editingArea.name}? Your diary entries will be kept.`)) return;
  setBusy(true);
  errorStatus.textContent = "";
  try {
    await api(`/api/areas/${editingArea.id}`, { method: "DELETE" });
    areas = areas.filter(area => area.id !== editingArea.id);
    dialog.close();
    renderAreas();
  } catch (error) {
    showError(error.message, errorStatus);
  } finally {
    setBusy(false);
  }
});

loadAreas();
window.addEventListener("pageshow", event => {
  if (event.persisted) loadAreas();
});
