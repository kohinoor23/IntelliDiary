import { api, formatEntryDate, formatSearchScores } from "./entry-api.js?v=search-scores";

const searchInput = document.querySelector('form[role="search"] input[type="search"]');

if (searchInput) {
  const searchForm = searchInput.closest("form");
  const dropdown = document.createElement("div");
  dropdown.id = "global-search-results";
  dropdown.className = "search-results";
  dropdown.hidden = true;
  dropdown.setAttribute("role", "region");
  dropdown.setAttribute("aria-label", "Search results");

  const status = document.createElement("p");
  status.className = "search-results-status";
  status.setAttribute("role", "status");
  dropdown.append(status);
  searchForm.append(dropdown);

  searchForm.noValidate = true;
  searchInput.autocomplete = "off";
  searchInput.setAttribute("aria-controls", dropdown.id);
  searchInput.setAttribute("aria-keyshortcuts", "Meta+K");

  let debounceTimer;
  let requestController;

  function closeResults() {
    clearTimeout(debounceTimer);
    requestController?.abort();
    dropdown.hidden = true;
  }

  function showStatus(message, isError = false) {
    dropdown.replaceChildren(status);
    dropdown.hidden = false;
    status.classList.toggle("search-results-error", isError);
    status.textContent = message;
  }

  function highlightText(element, value, pattern) {
    // Insert literal matches as text nodes to keep diary content safe.
    value.split(pattern).forEach((part, index) => {
      if (index % 2 === 0) {
        element.append(document.createTextNode(part));
      } else {
        const mark = document.createElement("mark");
        mark.textContent = part;
        element.append(mark);
      }
    });
  }

  function renderResults(results, query) {
    if (!results.length) {
      showStatus("No matching entries.");
      return;
    }

    showStatus(`${results.length} ${results.length === 1 ? "result" : "results"}`);
    const keywords = query.split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const pattern = new RegExp(`(${keywords.join("|")})`, "gi");

    for (const result of results) {
      const link = document.createElement("a");
      link.className = "search-result";
      link.href = `/entries?${new URLSearchParams({ id: result.id })}`;

      const heading = document.createElement("div");
      heading.className = "search-result-heading";
      const title = document.createElement("strong");
      highlightText(title, result.title, pattern);
      heading.append(title);

      if (result.date) {
        const date = document.createElement("time");
        date.dateTime = result.date;
        date.textContent = formatEntryDate(result.date);
        heading.append(date);
      }

      const preview = document.createElement("p");
      preview.className = "search-result-preview";
      if (result.content_preview) highlightText(preview, result.content_preview, pattern);
      else preview.textContent = "No content";

      const scores = document.createElement("p");
      scores.className = "search-result-scores";
      scores.textContent = formatSearchScores(result);
      link.append(heading, preview, scores);
      dropdown.append(link);
    }
  }

  function scheduleSearch() {
    closeResults();
    const query = searchInput.value.trim();
    if (!query) return;

    const controller = new AbortController();
    requestController = controller;
    showStatus("Searching entries…");
    debounceTimer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, limit: "10" });
        const results = await api(`/api/entries/search?${params}`, { signal: controller.signal });
        if (!controller.signal.aborted) renderResults(results, query);
      } catch {
        if (!controller.signal.aborted) showStatus("Could not search entries. Please try again.", true);
      }
    }, 400);
  }

  searchInput.addEventListener("input", scheduleSearch);
  for (const event of ["focus", "click"]) {
    searchInput.addEventListener(event, () => {
      if (dropdown.hidden) scheduleSearch();
    });
  }

  searchForm.addEventListener("submit", event => {
    if (!searchInput.value.trim()) event.preventDefault();
    closeResults();
  });

  document.addEventListener("click", event => {
    if (!searchForm.contains(event.target)) closeResults();
  });

  document.addEventListener("keydown", event => {
    if (event.metaKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      searchInput.focus();
      if (dropdown.hidden) scheduleSearch();
    } else if (event.key === "Escape" && !dropdown.hidden) {
      event.preventDefault();
      if (searchForm.contains(document.activeElement)) searchInput.focus();
      closeResults();
    }
  });
  window.addEventListener("pagehide", closeResults);
}
