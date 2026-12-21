import { showError } from "../shared/errors.js";
import { initVoiceInput } from "../shared/voice.js?v=errors";
import { api } from "../shared/entry-api.js?v=areas";

const writing = document.getElementById("entry-text");
const wordCount = document.getElementById("entry-word-count");
const persistButton = document.getElementById("save-entry");
const persistStatus = document.getElementById("save-entry-status");
const titleInput = document.querySelector(".entry-title");
const microphone = document.getElementById("record-voice");
const cancelEdit = document.getElementById("cancel-entry-edit");
const saveDialog = document.getElementById("entry-save-dialog");
const saveForm = document.getElementById("entry-save-form");
const confirmSave = document.getElementById("confirm-save");
const cancelSave = document.getElementById("cancel-save");
const saveStatus = document.getElementById("save-dialog-status");
const editType = document.getElementById("edit-entry-type");
const editDate = document.getElementById("edit-entry-date");
const shareEntry = document.getElementById("share-entry");
const areaList = document.getElementById("entry-area-list");
const areaStatus = document.getElementById("entry-area-status");
const manageAreas = document.getElementById("entry-area-manage");

const params = new URLSearchParams(window.location.search);
const editId = params.get("id");
const searchQuery = editId ? params.get("q") : null;
const editPath = editId ? `/api/entries/${encodeURIComponent(editId)}` : null;
const areaContext = params.get("area_id");
const areaId = Number(areaContext);
const requestedAreas = Number.isInteger(areaId) && areaId > 0 ? [areaId] : [];
const today = new Date();
editDate.value = [
  today.getFullYear(),
  String(today.getMonth() + 1).padStart(2, "0"),
  String(today.getDate()).padStart(2, "0")
].join("-");
editType.value = params.get("entry_type") === "recurring" ? "recurring" : "one_time";

let originalEntry;
let areasLoaded = false;
let manageOpened = false;
let saving = false;

function updateWordCount() {
  const count = (writing.value.match(/\S+/g) || []).length;
  wordCount.textContent = `${count} ${count === 1 ? "word" : "words"}`;
}

function selectedAreaIds() {
  return [...areaList.querySelectorAll("input:checked")].map(input => Number(input.value)).sort((a, b) => a - b);
}

async function loadAreas() {
  if (confirmSave.disabled) return;
  const selectedIds = areasLoaded ? selectedAreaIds() : originalEntry?.area_ids || requestedAreas;
  confirmSave.disabled = true;
  areaList.inert = true;
  areaStatus.textContent = "";
  if (!areasLoaded) areaList.textContent = "Loading areas…";

  try {
    const areas = await api("/api/areas");
    const availableIds = new Set(areas.map(area => area.id));
    areaList.replaceChildren();
    for (const area of areas) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = area.id;
      input.checked = selectedIds.includes(area.id);
      label.title = area.description;
      label.append(input, document.createTextNode(area.name));
      areaList.append(label);
    }
    if (!areas.length) areaList.textContent = "No areas yet";
    areasLoaded = true;
    if (selectedIds.some(id => !availableIds.has(id))) {
      showError("A selected area is no longer available.", areaStatus);
    }
  } catch (error) {
    if (!areasLoaded) areaList.textContent = "";
    showError(`Could not load areas. ${error.message}`, areaStatus);
  } finally {
    areaList.inert = false;
    confirmSave.disabled = false;
  }
}

function entryDetailsUrl(entryId, areaIds = originalEntry?.area_ids) {
  const destination = new URLSearchParams({ id: entryId });
  if (searchQuery) destination.set("q", searchQuery);
  if (areaContext && (!areaIds || areaIds.includes(Number(areaContext)))) destination.set("area_id", areaContext);
  return `/entries?${destination}`;
}

async function loadEntryForEditing() {
  document.title = "Edit Entry · IntelliDiary";
  document.querySelector(".entry-canvas").setAttribute("aria-label", "Edit journal entry");
  document.querySelector(".sidebar-new-entry").removeAttribute("aria-current");
  document.querySelector('.sidebar-nav a[href="/entries"]').setAttribute("aria-current", "page");
  persistButton.textContent = "Save changes";
  cancelEdit.href = entryDetailsUrl(editId);
  cancelEdit.hidden = false;
  persistButton.disabled = microphone.disabled = true;
  titleInput.readOnly = writing.readOnly = true;
  persistStatus.textContent = "Loading entry…";

  try {
    originalEntry = await api(editPath);
    titleInput.value = originalEntry.title;
    writing.value = originalEntry.content;
    editType.value = originalEntry.entry_type;
    editDate.value = originalEntry.entry_date || "";
    persistButton.disabled = microphone.disabled = false;
    titleInput.readOnly = writing.readOnly = false;
    persistStatus.textContent = "";
    updateWordCount();
  } catch (error) {
    showError(`Could not load entry. ${error.message}`, persistStatus);
  }
}

function openSaveDialog() {
  if (persistButton.disabled || saveDialog.open) return;
  if (!titleInput.value.trim()) {
    showError("Enter a title to save this entry.", persistStatus);
    titleInput.focus();
    return;
  }

  if (microphone.disabled || microphone.dataset.state !== "idle") {
    showError("Finish recording or transcribing before saving.", persistStatus);
    return;
  }

  persistStatus.textContent = "";
  saveStatus.textContent = "";
  document.getElementById("save-dialog-heading").textContent = originalEntry ? "Save changes" : "Save entry";
  confirmSave.textContent = originalEntry ? "Save changes" : "Save entry";
  saveDialog.showModal();
  loadAreas();
}

function setSaving(busy) {
  saving = busy;
  persistButton.disabled = confirmSave.disabled = cancelSave.disabled = busy;
  editDate.disabled = editType.disabled = shareEntry.disabled = busy;
  areaList.inert = busy;
}

async function saveEntry(event) {
  event.preventDefault();
  if (confirmSave.disabled || saving) return;
  const title = titleInput.value.trim();
  const content = writing.value;
  const extract = shareEntry.checked;

  if (extract && !content.trim()) {
    showError("Write something before sharing with IntelliDiary.", saveStatus);
    return;
  }

  setSaving(true);
  saveStatus.textContent = "Saving entry…";
  let savedEntry;

  try {
    const values = { title, content, entry_type: editType.value, entry_date: editDate.value || null };
    if (areasLoaded) {
      const areaIds = selectedAreaIds();
      if (!originalEntry || JSON.stringify(areaIds) !== JSON.stringify(originalEntry.area_ids)) values.area_ids = areaIds;
    } else if (!originalEntry && requestedAreas.length) {
      values.area_ids = requestedAreas;
    }
    if (originalEntry && titleInput.value === originalEntry.title) values.title = originalEntry.title;
    const payload = originalEntry
      ? Object.fromEntries(Object.entries(values).filter(([field, value]) => value !== originalEntry[field]))
      : values;
    const path = originalEntry ? `/api/entries/${encodeURIComponent(originalEntry.id)}` : "/api/entries";

    savedEntry = await api(path, {
      method: originalEntry ? "PATCH" : "POST",
      body: JSON.stringify(payload)
    });
    originalEntry = savedEntry;

    if (extract) {
      saveStatus.textContent = "Entry saved. Sharing with IntelliDiary…";
      await api("/api/entries/extract", {
        method: "POST",
        body: JSON.stringify({
          entry_id: savedEntry.id,
          entry_date: savedEntry.entry_date,
          text: savedEntry.content.trim()
        })
      });
    }

    window.location.replace(entryDetailsUrl(savedEntry.id));
  } catch (error) {
    if (savedEntry) {
      showError(`Entry saved, but sharing failed. ${error.message}`, saveStatus);
      const url = new URL(window.location.href);
      url.searchParams.set("id", savedEntry.id);
      window.history.replaceState(null, "", url);
      cancelEdit.href = entryDetailsUrl(savedEntry.id);
      cancelEdit.textContent = "View entry";
      cancelEdit.hidden = false;
      persistButton.textContent = confirmSave.textContent = "Save changes";
      document.getElementById("save-dialog-heading").textContent = "Save changes";
    } else {
      showError(`Could not save entry. ${error.message}`, saveStatus);
    }
    setSaving(false);
  }
}

writing.addEventListener("input", updateWordCount);
areaList.addEventListener("change", () => { areaStatus.textContent = ""; });
manageAreas.addEventListener("click", event => {
  if (saving) event.preventDefault();
  else manageOpened = true;
});
window.addEventListener("focus", () => {
  if (!manageOpened) return;
  manageOpened = false;
  if (saveDialog.open && !saving) loadAreas();
});
cancelSave.addEventListener("click", () => saveDialog.close());
saveDialog.addEventListener("cancel", event => {
  if (saving) event.preventDefault();
});
persistButton.addEventListener("click", openSaveDialog);
saveForm.addEventListener("submit", saveEntry);
window.addEventListener("pageshow", updateWordCount);
updateWordCount();
initVoiceInput({ writing, api });
if (editPath) loadEntryForEditing();
