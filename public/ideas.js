let ideaLoad = 0;
const ideaCategory = { idea: "Idee", wish: "Wunsch" };
let ideaHistory = [null];
const ideaDate = (value) => new Date(value).toLocaleDateString("de-DE");

function ideaFields(entry = {}) {
  return `<div class="two-col idea-fields">
    <label>Art<select name="category" required>
      <option value="idea"${entry.category !== "wish" ? " selected" : ""}>Idee</option>
      <option value="wish"${entry.category === "wish" ? " selected" : ""}>Wunsch</option>
    </select></label>
    <label>Titel<input name="title" required maxlength="120" value="${esc(entry.title || "")}" placeholder="Kurz und verständlich"></label>
  </div>
  <label>Beschreibung<textarea name="text" required maxlength="3000" rows="4" placeholder="Was möchtest du verbessern oder ergänzen?">${esc(entry.text || "")}</textarea></label>`;
}
const ideaBody = (form) => JSON.stringify(Object.fromEntries(new FormData(form)));

function ideaCard(entry) {
  return `<article class="idea-card">
    <div class="idea-card-head"><span class="idea-type">${esc(ideaCategory[entry.category])}</span>
      <span class="small">Eingetragen am ${esc(ideaDate(entry.createdAt))}</span></div>
    <h3>${esc(entry.title)}</h3>
    <p class="idea-text">${esc(entry.text)}</p>
    ${entry.author ? `<p class="idea-author"><strong>Von:</strong> ${esc(entry.author.name)}${entry.author.email ? ` · ${esc(entry.author.email)}` : ""}</p>` : ""}
    ${entry.updatedAt !== entry.createdAt ? `<p class="small">Bearbeitet am ${esc(ideaDate(entry.updatedAt))}</p>` : ""}
    ${entry.editable ? `<div class="actions"><button class="btn secondary" data-edit-idea="${esc(entry.id)}">Bearbeiten</button><button class="btn secondary" data-delete-idea="${esc(entry.id)}">Löschen</button></div>` : ""}
  </article>`;
}

async function renderIdeas(reset = false) {
  if (reset) ideaHistory = [null];
  const sequence = ++ideaLoad;
  const owner = state.currentUserId;
  app.innerHTML = `<div class="view-head" id="ideen"><div><h2>Ideen- und Wunschliste</h2></div>
    <p>Was fehlt dir bei Probier mein Bier? Teile deine Ideen und Wünsche mit uns.</p></div>
    ${owner ? `<form id="ideaForm" class="panel idea-form">
      <h3>Neuen Eintrag erstellen</h3>${ideaFields()}
      <p class="small">Deine Einträge sehen nur du und die Administratoren. Bitte keine privaten Kontaktdaten oder vertraulichen Angaben eintragen.</p>
      <button class="btn acid" type="submit">Eintrag speichern</button>
    </form><div id="ideaList" aria-live="polite"><p class="empty">Einträge werden geladen …</p></div>`
    : '<div class="panel"><p>Melde dich an, um eigene Ideen und Wünsche einzutragen und zu verwalten.</p><button class="btn acid" data-idea-login>Anmelden</button></div>'}`;
  if (!owner) return;
  const form = document.querySelector("#ideaForm");
  onSubmit(form, async () => {
    await api("ideas", { method: "POST", body: ideaBody(form) });
    if (state.view !== "ideas" || state.currentUserId !== owner) return;
    flash("Dein Eintrag wurde gespeichert.");
    await renderIdeas(true);
  });
  const list = document.querySelector("#ideaList");
  try {
    const after = ideaHistory[ideaHistory.length - 1];
    const data = await api("ideas" + (after ? "?" + new URLSearchParams({ after }) : ""));
    if (sequence !== ideaLoad || state.view !== "ideas" || state.currentUserId !== owner) return;
    list.innerHTML = `<div class="view-head"><h3>${data.admin ? "Alle Einträge" : "Meine Einträge"}</h3></div>
      <div class="idea-list">${data.entries.length ? data.entries.map(ideaCard).join("") : '<p class="empty">Auf dieser Seite gibt es noch keine Einträge.</p>'}</div>
      <nav class="idea-pager" aria-label="Seiten der Ideen- und Wunschliste">
        ${ideaHistory.length > 1 ? '<button class="btn secondary" data-idea-prev>Zurück</button>' : ""}
        <span>Seite ${ideaHistory.length}</span>
        ${data.nextCursor ? '<button class="btn secondary" data-idea-next>Weiter</button>' : ""}
      </nav>`;
    // Keep entries in this render's closure; do not retain other users' text globally.
    list.querySelectorAll("[data-edit-idea]").forEach(button => button.addEventListener("click", () => {
      const entry = data.entries.find(i => i.id === button.dataset.editIdea && i.editable);
      if (entry) editIdea(entry);
    }));
    list.querySelectorAll("[data-delete-idea]").forEach(button => button.addEventListener("click", async () => {
      if (!confirm("Diesen eigenen Eintrag endgültig löschen?")) return;
      button.disabled = true;
      try {
        await api("ideas/" + encodeURIComponent(button.dataset.deleteIdea), { method: "DELETE" });
        if (state.view === "ideas" && state.currentUserId === owner) {
          flash("Eintrag gelöscht.");
          await renderIdeas(true);
        }
      } catch (error) {
        flash(error.message);
        button.disabled = false;
      }
    }));
    list.querySelector("[data-idea-prev]")?.addEventListener("click", () => {
      ideaHistory.pop();
      void renderIdeas();
    });
    list.querySelector("[data-idea-next]")?.addEventListener("click", () => {
      ideaHistory.push(data.nextCursor);
      void renderIdeas();
    });
  } catch (error) {
    if (sequence === ideaLoad && state.view === "ideas")
      list.innerHTML = `<p class="empty" role="alert">${esc(error.message)}</p><button class="btn secondary" data-idea-retry>Erneut versuchen</button>`;
  }
}

function editIdea(entry) {
  dialog.innerHTML = `<div class="dialog-inner"><h2>Eintrag bearbeiten</h2>
    <form id="editIdeaForm">${ideaFields(entry)}
    <div class="actions"><button class="btn acid" type="submit">Änderungen speichern</button><button class="btn secondary" type="button" data-close>Abbrechen</button></div>
    </form></div>`;
  dialog.showModal();
  const form = document.querySelector("#editIdeaForm");
  onSubmit(form, async () => {
    await api("ideas/" + encodeURIComponent(entry.id), { method: "PATCH", body: ideaBody(form) });
    dialog.close();
    flash("Änderungen gespeichert.");
    if (state.view === "ideas") await renderIdeas();
  });
}
