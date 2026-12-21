(() => {
  function requireSession() {
    if (!localStorage.getItem("id_token")) {
      window.location.replace("/signin");
    }
  }

  requireSession();
  window.addEventListener("pageshow", requireSession);
  window.addEventListener("storage", event => {
    if (event.key === "id_token" || event.key === null) requireSession();
  });
})();
