import { showError } from "../shared/errors.js";
import { initVoiceInput } from "../shared/voice.js?v=errors";
import { api } from "../shared/entry-api.js?v=areas";

const writing = document.getElementById("entry-text");
const wordCount = document.getElementById("entry-word-count");
const persistButton = document.getElementById("save-entry");
const draftButton = document.getElementById("save-draft");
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
let requestedDraftId = params.get("draft_id");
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
let draftId;
let draftAreas = [];
let areasLoaded = false;
let manageOpened = false;
let saving = false;
let loadingDraft = false;
let draftUnavailable = false;
let localDraft;
let cacheKey;
let autosaveTimer;
let autosaveInterval;
let sessionToken;
let cachePrefix;

try {
  sessionToken = localStorage.getItem("id_token");
  const encoded = sessionToken?.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
  const user = JSON.parse(atob(encoded));
  if (user.uid != null) cachePrefix = `intellidiary:draft:${user.uid}:`;
} catch {
  // The editor can still use the API if browser storage is unavailable.
}

function sameSession() {
  try {
    return localStorage.getItem("id_token") === sessionToken && Boolean(sessionToken);
  } catch {
    return false;
  }
}

function cacheDraft() {
  if (!cachePrefix || !localDraft || !sameSession()) return;
  const key = cachePrefix + (localDraft.draftId ? `server:${localDraft.draftId}` : `local:${localDraft.clientId}`);
  try {
    localStorage.setItem(key, JSON.stringify(localDraft));
    if (cacheKey && cacheKey !== key) localStorage.removeItem(cacheKey);
    cacheKey = key;
  } catch {
    // Keep the in-memory draft available for synchronization.
  }
}

function recoverDraft() {
  if (!cachePrefix || !sameSession()) return;
  try {
    const clientId = params.get("local_draft_id");
    if (requestedDraftId || clientId) {
      cacheKey = cachePrefix + (requestedDraftId ? `server:${requestedDraftId}` : `local:${clientId}`);
      localDraft = JSON.parse(localStorage.getItem(cacheKey));
    } else {
      // A fresh editor can recover the latest draft that never received a server ID.
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(`${cachePrefix}local:`)) continue;
        const draft = JSON.parse(localStorage.getItem(key));
        if (draft?.pending && (!localDraft || draft.updatedAt > localDraft.updatedAt)) {
          localDraft = draft;
          cacheKey = key;
        }
      }
    }
  } catch {
    // A corrupt or unavailable cache must not prevent opening the editor.
  }
}

function rememberDraft() {
  const url = new URL(window.location.href);
  if (draftId) {
    url.searchParams.set("draft_id", draftId);
    url.searchParams.delete("local_draft_id");
  } else if (localDraft) {
    url.searchParams.set("local_draft_id", localDraft.clientId);
  }
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

function clearDraftCache() {
  clearTimeout(autosaveTimer);
  clearInterval(autosaveInterval);
  try {
    if (cacheKey) localStorage.removeItem(cacheKey);
  } catch {
    // Saving the entry succeeded even if browser storage could not be cleared.
  }
  localDraft = undefined;
  cacheKey = undefined;
}

function recordDraftInput() {
  if ((editPath && !requestedDraftId) || originalEntry || loadingDraft || !sameSession()) return;
  localDraft = {
    clientId: localDraft?.clientId || crypto.getRandomValues(new Uint32Array(4)).join("-"),
    draftId: draftId || null,
    title: titleInput.value,
    content: writing.value,
    updatedAt: Date.now(),
    serverUpdatedAt: localDraft?.serverUpdatedAt,
    pending: true
  };
  cacheDraft();
  rememberDraft();
  scheduleAutosave();
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  if (localDraft?.pending && !draftUnavailable) autosaveTimer = setTimeout(() => saveDraft(true), 2000);
}

function updateWordCount() {
  const count = (writing.value.match(/\S+/g) || []).length;
  wordCount.textContent = `${count} ${count === 1 ? "word" : "words"}`;
}

function selectedAreaIds() {
  return [...areaList.querySelectorAll("input:checked")].map(input => Number(input.value)).sort((a, b) => a - b);
}

async function loadAreas() {
  if (confirmSave.disabled) return;
  const selectedIds = areasLoaded ? selectedAreaIds() : originalEntry?.area_ids || (draftAreas.length ? draftAreas : requestedAreas);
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
  draftButton.style.display = "none";
  draftButton.disabled = true;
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

async function loadDraftForEditing() {
  loadingDraft = true;
  draftId = requestedDraftId;
  cancelEdit.href = "/entries?drafts=1";
  cancelEdit.hidden = false;
  persistButton.disabled = draftButton.disabled = microphone.disabled = true;
  titleInput.readOnly = writing.readOnly = true;
  persistStatus.textContent = "Loading draft…";
  try {
    const draft = await api(`/api/drafts/${encodeURIComponent(requestedDraftId)}`);
    if (!sameSession()) return;
    draftId = draft.id;
    draftAreas = draft.area_ids;
    const useLocal = localDraft?.pending || (localDraft?.serverUpdatedAt > Date.parse(draft.updated_at));
    titleInput.value = useLocal ? localDraft.title : draft.title;
    writing.value = useLocal ? localDraft.content : draft.content;
    editType.value = draft.entry_type;
    if (draft.entry_date) editDate.value = draft.entry_date;
    if (!useLocal) {
      localDraft = {
        clientId: localDraft?.clientId || crypto.getRandomValues(new Uint32Array(4)).join("-"), draftId,
        title: draft.title, content: draft.content,
        updatedAt: Date.parse(draft.updated_at), serverUpdatedAt: Date.parse(draft.updated_at), pending: false
      };
      cacheDraft();
    }
    persistStatus.textContent = "";
  } catch (error) {
    if (!sameSession()) return;
    if (!localDraft || error.message === "Draft not found") {
      draftUnavailable = true;
      if (localDraft) {
        titleInput.value = localDraft.title;
        writing.value = localDraft.content;
        updateWordCount();
      }
      showError(`Could not load draft. ${error.message}`, persistStatus);
      return;
    }
    titleInput.value = localDraft.title;
    writing.value = localDraft.content;
    persistStatus.textContent = "Draft recovered locally. Waiting to synchronize.";
  } finally {
    loadingDraft = false;
    if (!draftUnavailable && sameSession()) {
      persistButton.disabled = draftButton.disabled = microphone.disabled = false;
      titleInput.readOnly = writing.readOnly = false;
      updateWordCount();
      scheduleAutosave();
    }
  }
}

function openSaveDialog() {
  if (saving || persistButton.disabled || saveDialog.open || draftUnavailable || !sameSession()) return;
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
  const label = originalEntry ? "Save changes" : "Save entry";
  document.getElementById("save-dialog-heading").textContent = label;
  confirmSave.textContent = label;
  saveDialog.showModal();
  loadAreas();
}

function setSaving(busy) {
  saving = busy;
  persistButton.disabled = busy || draftUnavailable;
  confirmSave.disabled = cancelSave.disabled = busy;
  draftButton.disabled = busy || draftUnavailable || Boolean(originalEntry);
  editDate.disabled = editType.disabled = busy;
  shareEntry.disabled = busy;
  areaList.inert = busy;
}

async function persistDraft(values) {
  if (!sameSession()) throw new Error("Signin again to continue.");
  const snapshot = localDraft;
  const path = draftId ? `/api/drafts/${encodeURIComponent(draftId)}` : "/api/drafts";
  const draft = await api(path, {
    method: draftId ? "PATCH" : "POST",
    body: JSON.stringify(values)
  });
  if (!sameSession()) throw new Error("Signin again to continue.");
  draftId = draft.id;
  draftAreas = draft.area_ids;
  if (!localDraft) {
    localDraft = {
      clientId: crypto.getRandomValues(new Uint32Array(4)).join("-"), title: values.title, content: values.content,
      updatedAt: Date.now(), pending: false
    };
  }
  localDraft.draftId = draftId;
  localDraft.serverUpdatedAt = Date.parse(draft.updated_at);
  if (localDraft === snapshot) localDraft.pending = false;
  cacheDraft();
  rememberDraft();
}

async function saveDraft(automatic = false) {
  if (saving || draftButton.disabled || saveDialog.open || loadingDraft || draftUnavailable || !sameSession()) return;
  if (automatic && !localDraft?.pending) return;
  if (automatic && !navigator.onLine) return;
  if (automatic && !draftId && !titleInput.value.trim() && !writing.value.trim()) return;
  if (microphone.disabled || microphone.dataset.state !== "idle") {
    if (!automatic) showError("Finish recording or transcribing before saving.", persistStatus);
    return;
  }

  clearTimeout(autosaveTimer);
  setSaving(true);
  if (!automatic) persistStatus.textContent = "Saving draft…";
  let succeeded = false;
  try {
    if (!localDraft) recordDraftInput();
    await persistDraft({ title: titleInput.value, content: writing.value });
    succeeded = true;
    if (!automatic) persistStatus.textContent = "Draft saved.";
  } catch (error) {
    if (error.message === "Draft not found" && draftId) {
      draftUnavailable = true;
      persistStatus.textContent = "This draft is no longer available. Your local content is retained.";
    }
    if (!automatic) showError(`Could not save draft. ${error.message}`, persistStatus);
  } finally {
    setSaving(false);
    if (succeeded) scheduleAutosave();
  }
}

async function saveEntry(event) {
  event.preventDefault();
  if (confirmSave.disabled || saving || draftUnavailable || !sameSession()) return;
  const title = titleInput.value.trim();
  const content = writing.value;
  const extract = shareEntry.checked;

  if (!title) {
    showError("Enter a title to save this entry.", saveStatus);
    return;
  }

  if (extract && !content.trim()) {
    showError("Write something before sharing with IntelliDiary.", saveStatus);
    return;
  }

  clearTimeout(autosaveTimer);
  clearInterval(autosaveInterval);
  setSaving(true);
  saveStatus.textContent = "Saving entry…";
  let savedEntry;

  try {
    const values = { title, content, entry_type: editType.value, entry_date: editDate.value || null };
    if (areasLoaded) {
      const areaIds = selectedAreaIds();
      if (!originalEntry || JSON.stringify(areaIds) !== JSON.stringify(originalEntry.area_ids)) values.area_ids = areaIds;
    } else if (draftId) {
      values.area_ids = draftAreas.length ? draftAreas : requestedAreas;
    } else if (!originalEntry && requestedAreas.length) {
      values.area_ids = requestedAreas;
    }
    if (originalEntry && titleInput.value === originalEntry.title) values.title = originalEntry.title;
    const payload = originalEntry
      ? Object.fromEntries(Object.entries(values).filter(([field, value]) => value !== originalEntry[field]))
      : values;
    const path = originalEntry ? `/api/entries/${encodeURIComponent(originalEntry.id)}` : "/api/entries";

    if (draftId) {
      await persistDraft(values);
      if (!sameSession()) throw new Error("Signin again to continue.");
      savedEntry = await api(`/api/drafts/${encodeURIComponent(draftId)}/finalize`, { method: "POST" });
      draftId = undefined;
    } else {
      savedEntry = await api(path, {
        method: originalEntry ? "PATCH" : "POST",
        body: JSON.stringify(payload)
      });
    }
    clearDraftCache();
    originalEntry = savedEntry;
    draftButton.style.display = "none";

    if (extract) {
      if (!sameSession()) throw new Error("Signin again to continue.");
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
      url.searchParams.delete("draft_id");
      url.searchParams.delete("local_draft_id");
      url.searchParams.set("id", savedEntry.id);
      window.history.replaceState(null, "", url);
      cancelEdit.href = entryDetailsUrl(savedEntry.id);
      cancelEdit.textContent = "View entry";
      cancelEdit.hidden = false;
      persistButton.textContent = confirmSave.textContent = "Save changes";
      document.getElementById("save-dialog-heading").textContent = "Save changes";
    } else {
      if (error.message === "Draft not found" && draftId) draftUnavailable = true;
      showError(`Could not save entry. ${error.message}`, saveStatus);
    }
    setSaving(false);
    if (!savedEntry && !draftUnavailable && !originalEntry) {
      autosaveInterval = setInterval(() => saveDraft(true), 15000);
      scheduleAutosave();
    }
  }
}

writing.addEventListener("input", updateWordCount);
writing.addEventListener("input", recordDraftInput);
titleInput.addEventListener("input", recordDraftInput);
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
saveDialog.addEventListener("close", scheduleAutosave);
persistButton.addEventListener("click", () => openSaveDialog());
draftButton.addEventListener("click", () => saveDraft());
saveForm.addEventListener("submit", saveEntry);
window.addEventListener("pageshow", updateWordCount);
updateWordCount();
initVoiceInput({ writing, api });
if (editPath && !requestedDraftId) {
  loadEntryForEditing();
} else {
  recoverDraft();
  if (!requestedDraftId && localDraft?.draftId) requestedDraftId = localDraft.draftId;
  if (requestedDraftId) {
    loadDraftForEditing();
  } else if (localDraft && !localDraft.draftId) {
    titleInput.value = localDraft.title;
    writing.value = localDraft.content;
    rememberDraft();
    updateWordCount();
    scheduleAutosave();
  }
  autosaveInterval = setInterval(() => saveDraft(true), 15000);
  window.addEventListener("online", () => saveDraft(true));
}

window.addEventListener("storage", event => {
  if ((event.key === "id_token" || event.key === null) && !sameSession()) {
    clearTimeout(autosaveTimer);
    clearInterval(autosaveInterval);
    window.location.reload();
  }
});
