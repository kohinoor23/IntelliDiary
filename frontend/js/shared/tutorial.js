(() => {
  const storageKey = "intellidiary-tutorial";
  const menAtWork = "Men at work.";
  const copy = {
    tutorialOn: "Turn on tutorial mode to see extra help when you hover.",
    tutorialOff: "Turn off tutorial mode.",
    search: "Enter keywords to filter your diary entries.",
    theme: "Switch between light and dark mode.",
    notifications: menAtWork,
    profile: "Open your account menu.",
    signOut: "Sign out of IntelliDiary.",
    newEntry: "Click to create a new entry. Use a one-time entry for a single moment, or a recurring entry for something you return to.",
    oneTimeEntry: "Write a one-time note for a single day or moment.",
    recurringEntry: "Write a recurring note for a habit, routine, or topic you come back to.",
    home: "Go to your dashboard.",
    entries: "Browse, search, and open your saved diary entries.",
    liked: "See the places, food, and other things you enjoyed, pulled from your entries.",
    ask: "Ask questions and get answers based on your diary.",
    collapse: "Collapse or expand the sidebar.",
    feedback: "Send a note about IntelliDiary.",
    openEntry: "Open this entry.",
    date: "Set the date this entry belongs to.",
    areas: "Choose the life areas this entry is about.",
    mic: "Record a voice note and add the transcript to this entry.",
    extract: "Save this entry and pull liked items into Things You Liked.",
    saveOneTime: "Save this as a one-time entry.",
    saveRecurring: "Save this as a recurring entry.",
    saveEntry: "Save this entry.",
    saveChanges: "Save your edits to this entry.",
    cancel: "Leave this entry.",
    entryDetails: "Change whether this is a one-time or recurring entry.",
    title: "Give this entry a title. A title is required to save.",
    writing: "Write your diary entry here.",
    addTranscript: "Add the transcript to this entry.",
    discardTranscript: "Discard this transcript.",
    wordCount: "Shows how many words you have written.",
    filterAllEntries: "Show every saved entry.",
    filterOneTime: "Show only one-time entries.",
    filterRecurring: "Show only recurring entries.",
    clearSearch: "Clear the current search and show all entries.",
    resizeList: "Drag to resize the entry list.",
    shareEntry: "Extract liked items from this entry into Things You Liked.",
    editEntry: "Edit this entry.",
    moreEntryActions: "More actions for this entry.",
    changeEntryType: "Switch this entry between one-time and recurring.",
    deleteEntry: "Delete this entry.",
    filterAllItems: "Show every liked item.",
    refreshItems: "Reload liked items from your diary.",
    openItem: "Open this item to see where you mentioned it.",
    newChat: "Start a new conversation with your diary.",
    openConversation: "Open this conversation.",
    conversationMenu: "Rename or delete this conversation.",
    renameConversation: "Rename this conversation.",
    deleteConversation: "Delete this conversation.",
    suggestion: "Ask this sample question.",
    question: "Ask a question about your diary.",
    send: "Send your question."
  };

  const sidebarCopy = {
    Home: copy.home,
    Entries: copy.entries,
    "Things You Liked": copy.liked,
    "Ask Your Diary": copy.ask,
    Insights: menAtWork,
    Search: menAtWork,
    Areas: menAtWork,
    Templates: menAtWork,
    Notes: menAtWork,
    Archive: menAtWork,
    Settings: menAtWork
  };

  let tutorialEnabled = localStorage.getItem(storageKey) === "on";
  let tooltip;
  let activeTarget;
  let pendingTarget;
  let showTimer;

  function setTutorial(element, text) {
    if (element && text) element.dataset.tutorial = text;
  }

  function applyTutorialState() {
    document.documentElement.dataset.tutorial = tutorialEnabled ? "on" : "off";
    document.querySelectorAll("[data-tutorial-toggle]").forEach(button => {
      button.setAttribute("aria-pressed", String(tutorialEnabled));
      button.setAttribute("aria-label", tutorialEnabled ? "Turn off tutorial mode" : "Turn on tutorial mode");
      setTutorial(button, tutorialEnabled ? copy.tutorialOff : copy.tutorialOn);
    });
    syncNativeTitles();
    if (!tutorialEnabled) hideTooltip();
  }

  function persistTutorial(enabled) {
    tutorialEnabled = enabled;
    localStorage.setItem(storageKey, enabled ? "on" : "off");
    applyTutorialState();
  }

  function saveButtonCopy(button) {
    const label = button.textContent.trim().toLowerCase();
    if (label === "save changes") return copy.saveChanges;
    if (label === "save one-time entry") return copy.saveOneTime;
    if (label === "save recurring entry") return copy.saveRecurring;
    return copy.saveEntry;
  }

  function applyCopy() {
    setTutorial(document.querySelector("form.search"), copy.search);
    setTutorial(document.querySelector("[data-theme-toggle]"), copy.theme);
    setTutorial(document.querySelector('[aria-label="Notifications"]'), copy.notifications);
    setTutorial(document.querySelector("[data-profile-toggle]"), copy.profile);
    setTutorial(document.querySelector(".profile-sign-out"), copy.signOut);
    setTutorial(document.querySelector(".sidebar-new-entry summary"), copy.newEntry);
    setTutorial(document.querySelector('.sidebar-entry-types a[href*="one_time"]'), copy.oneTimeEntry);
    setTutorial(document.querySelector('.sidebar-entry-types a[href*="recurring"]'), copy.recurringEntry);
    setTutorial(document.querySelector(".sidebar-collapse"), copy.collapse);
    setTutorial(document.querySelector(".sidebar-feedback"), copy.feedback);

    document.querySelectorAll(".sidebar-nav a, .sidebar-footer a").forEach(link => {
      setTutorial(link, sidebarCopy[link.textContent.trim()]);
    });

    document.querySelectorAll(".area-card").forEach(card => setTutorial(card, menAtWork));
    document.querySelectorAll(".entry-name").forEach(link => setTutorial(link, copy.openEntry));

    setTutorial(document.querySelector(".entry-date-control"), copy.date);
    setTutorial(document.querySelector(".entry-area"), copy.areas);
    setTutorial(document.getElementById("record-voice"), copy.mic);
    setTutorial(document.getElementById("save-and-extract"), copy.extract);
    const saveButton = document.getElementById("save-entry");
    if (saveButton) setTutorial(saveButton, saveButtonCopy(saveButton));
    setTutorial(document.getElementById("cancel-entry-edit"), copy.cancel);
    setTutorial(document.getElementById("entry-edit-options"), copy.entryDetails);
    setTutorial(document.querySelector(".entry-more"), menAtWork);
    setTutorial(document.querySelector(".entry-title"), copy.title);
    setTutorial(document.querySelector(".entry-writing"), copy.writing);
    setTutorial(document.getElementById("add-transcript"), copy.addTranscript);
    setTutorial(document.getElementById("discard-transcript"), copy.discardTranscript);
    document.querySelectorAll(".entry-tools button").forEach(button => setTutorial(button, menAtWork));
    setTutorial(document.getElementById("entry-word-count"), copy.wordCount);

    setTutorial(document.querySelector('[data-filter=""]'), copy.filterAllEntries);
    setTutorial(document.querySelector('[data-filter="one_time"]'), copy.filterOneTime);
    setTutorial(document.querySelector('[data-filter="recurring"]'), copy.filterRecurring);
    setTutorial(document.querySelector("#entry-search-summary a"), copy.clearSearch);
    setTutorial(document.getElementById("entries-divider"), copy.resizeList);
    setTutorial(document.getElementById("extract-entry"), copy.shareEntry);
    setTutorial(document.getElementById("edit-entry"), copy.editEntry);
    setTutorial(document.querySelector(".entries-menu summary"), copy.moreEntryActions);
    setTutorial(document.getElementById("change-entry-type"), copy.changeEntryType);
    setTutorial(document.getElementById("delete-entry"), copy.deleteEntry);
    document.querySelectorAll(".entry-list-card").forEach(card => setTutorial(card, copy.openEntry));

    setTutorial(document.querySelector('[data-category=""]'), copy.filterAllItems);
    document.querySelectorAll("[data-category]").forEach(button => {
      const category = button.dataset.category;
      if (!category) return;
      setTutorial(button, `Show only liked ${button.textContent.trim().toLowerCase()} items.`);
    });
    setTutorial(document.getElementById("refresh-items"), copy.refreshItems);
    document.querySelectorAll(".item-card").forEach(card => setTutorial(card, copy.openItem));

    setTutorial(document.getElementById("recall-new-chat"), copy.newChat);
    document.querySelectorAll(".recall-history-title").forEach(button => setTutorial(button, copy.openConversation));
    document.querySelectorAll(".recall-history-menu-button").forEach(button => setTutorial(button, copy.conversationMenu));
    document.querySelectorAll(".recall-history-menu button").forEach(button => {
      const label = button.textContent.trim();
      if (label === "Rename") setTutorial(button, copy.renameConversation);
      if (label === "Delete") setTutorial(button, copy.deleteConversation);
    });
    document.querySelectorAll("[data-recall-suggestion]").forEach(button => setTutorial(button, copy.suggestion));
    setTutorial(document.getElementById("recall-question"), copy.question);
    setTutorial(document.getElementById("recall-send"), copy.send);

    document.querySelectorAll("[data-tutorial-toggle]").forEach(button => {
      setTutorial(button, tutorialEnabled ? copy.tutorialOff : copy.tutorialOn);
    });
    syncNativeTitles();
  }

  function syncNativeTitles() {
    document.querySelectorAll("[data-tutorial]").forEach(element => {
      if (tutorialEnabled) {
        if (element.hasAttribute("title")) {
          element.dataset.nativeTitle = element.getAttribute("title");
          element.removeAttribute("title");
        }
      } else if (element.dataset.nativeTitle) {
        element.setAttribute("title", element.dataset.nativeTitle);
        delete element.dataset.nativeTitle;
      }
    });
  }

  function ensureTooltip() {
    if (tooltip) return tooltip;
    tooltip = document.createElement("div");
    tooltip.className = "tutorial-tooltip";
    tooltip.id = "tutorial-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.hidden = true;
    document.body.append(tooltip);
    return tooltip;
  }

  function hideTooltip() {
    clearTimeout(showTimer);
    activeTarget = undefined;
    pendingTarget = undefined;
    if (!tooltip) return;
    tooltip.hidden = true;
    tooltip.textContent = "";
  }

  function placeTooltip(target) {
    const tip = ensureTooltip();
    const bounds = target.getBoundingClientRect();
    const tipBounds = tip.getBoundingClientRect();
    const gap = 8;
    let left = bounds.left + bounds.width / 2 - tipBounds.width / 2;
    let top = bounds.bottom + gap;
    left = Math.min(Math.max(8, left), window.innerWidth - tipBounds.width - 8);
    if (top + tipBounds.height > window.innerHeight - 8) {
      top = Math.max(8, bounds.top - tipBounds.height - gap);
    }
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function tutorialTarget(node) {
    if (!(node instanceof Element)) return null;
    const toggle = node.closest("[data-tutorial-toggle]");
    if (toggle) return toggle;
    if (!tutorialEnabled) return null;
    return node.closest("[data-tutorial]");
  }

  function showTooltip(target) {
    if (target.id === "save-entry") setTutorial(target, saveButtonCopy(target));
    const text = target.dataset.tutorial;
    if (!text) return;
    const tip = ensureTooltip();
    activeTarget = target;
    tip.textContent = text;
    tip.hidden = false;
    placeTooltip(target);
  }

  function scheduleTooltip(target) {
    if (activeTarget === target && tooltip && !tooltip.hidden) return;
    if (pendingTarget === target) return;
    pendingTarget = target;
    clearTimeout(showTimer);
    showTimer = setTimeout(() => {
      pendingTarget = undefined;
      showTooltip(target);
    }, 180);
  }

  applyTutorialState();

  document.addEventListener("DOMContentLoaded", () => {
    applyCopy();
    applyTutorialState();

    document.querySelectorAll("[data-tutorial-toggle]").forEach(button => {
      button.addEventListener("click", () => {
        persistTutorial(!tutorialEnabled);
        showTooltip(button);
      });
    });

    const observer = new MutationObserver(() => applyCopy());
    observer.observe(document.body, { childList: true, subtree: true });

    document.addEventListener("pointerover", event => {
      const target = tutorialTarget(event.target);
      if (!target) {
        if (activeTarget && !activeTarget.contains(event.target)) hideTooltip();
        return;
      }
      scheduleTooltip(target);
    });

    document.addEventListener("pointerout", event => {
      const target = tutorialTarget(event.target);
      if (!target) return;
      if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return;
      hideTooltip();
    });

    document.addEventListener("focusin", event => {
      const target = tutorialTarget(event.target);
      if (target) showTooltip(target);
    });

    document.addEventListener("focusout", event => {
      const target = tutorialTarget(event.target);
      if (target) hideTooltip();
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") hideTooltip();
    });

    window.addEventListener("scroll", hideTooltip, true);
    window.addEventListener("resize", hideTooltip);
  });
})();
