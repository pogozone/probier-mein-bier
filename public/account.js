function accountBar() {
  const d = state.data;
  const bar = document.querySelector("#account");
  bar.innerHTML = d.currentUserId
    ? `<span>${esc(user(d.currentUserId)?.name)} · ${d.sea ? "Konto" : "E-Mail"}</span>
 ${d.sea ? '<button class="btn secondary" data-dashboard>Dashboard</button>' : ""}
 <button class="btn secondary" data-logout>Abmelden</button>`
    : '<button class="btn" data-login>Anmelden</button>';
}
function loginBox(next, registration = false) {
  const d = state.data;
  const emailForm = `
    <form id="login">
      <label>E-Mail-Adresse
        <input type="email" name="email" required autocomplete="email" aria-describedby="login-email-help">
      </label>
      <p class="small" id="login-email-help">${registration ? "Bestätige zunächst deine E-Mail-Adresse mit einem sechsstelligen Code. Danach legst du Benutzername und Kennwort für dein SeaSpider-Konto fest." : "Gib deine E-Mail-Adresse ein. Wir schicken dir einen sechsstelligen Anmeldecode. Gib ihn anschließend hier ein. Du brauchst kein Passwort."}</p>
      <button class="btn" type="submit">Anmeldecode per E-Mail senden</button>
    </form>`;
  const unavailable = d.seaEnabled
    ? "Die Anmeldung per E-Mail ist derzeit nicht verfügbar. Du kannst dich mit deinem Konto anmelden."
    : "Die Anmeldung per E-Mail ist derzeit nicht verfügbar. Bitte versuche es später erneut.";
  dialog.innerHTML = `<div class="dialog-inner"><h2>${registration ? "SeaSpider-Konto per E-Mail erstellen" : "Anmelden oder registrieren"}</h2>
    ${d.mailEnabled ? emailForm : `<p>${unavailable}</p>`}
    ${
      !registration && d.seaEnabled
        ? `<hr><h3>Mit Konto anmelden</h3>
      <p class="small">Mit einem Konto kannst du zusätzlich die Bewertungen anderer lesen und das Dashboard nutzen. Hast du ein Bier selbst angefragt, siehst du die Bewertungen anderer erst wieder, wenn du selbst bewertet hast.</p>
      <div class="actions"><button class="btn secondary" data-sea>Mit SeaSpider anmelden (auch Google)</button></div>
      <h3>Noch kein Konto?</h3>
      <p class="small">SeaSpider ist der zentrale Anmeldedienst von Probier mein Bier. Er ist kein externer Social-Login-Anbieter. Ein Konto kannst du mit eigener E-Mail-Adresse oder über Google erstellen.</p>
      <div class="actions">${d.mailEnabled ? '<button class="btn secondary" data-email-register>Mit E-Mail bei SeaSpider registrieren</button>' : '<p class="small">Die Kontoerstellung per E-Mail ist derzeit nicht verfügbar.</p>'}<button class="btn secondary" data-google-register>Mit Google registrieren</button></div>`
        : registration ? '<p class="small">Du kannst jederzeit abbrechen und mit deinem bestätigten E-Mail-Zugang weitermachen.</p><button class="btn secondary" data-login-back>Zurück zur Anmeldung</button>' : '<p class="small">Die Anmeldung mit Konto ist momentan nicht verfügbar.</p>'
    }
    <nav class="login-links" aria-label="Informationen zur Anmeldung"><a href="./hilfe.html#registrierung">Anmeldearten erklärt</a><a href="./datenschutz.html">Datenschutz</a></nav>
    <div class="actions"><button class="btn secondary" data-close>Schließen</button></div></div>`;
  dialog.showModal();
  const form = document.querySelector("#login");
  if (!form) return;
  onSubmit(form, async () => {
    const values = Object.fromEntries(new FormData(form));
    if (values.email) {
      await api("auth/pin", { method: "POST", body: JSON.stringify(values) });
      form.innerHTML = `
        <p>Wir haben einen sechsstelligen Anmeldecode an <strong>${esc(values.email)}</strong> geschickt.</p>
        <label>Anmeldecode aus der E-Mail
          <input autocomplete="one-time-code" name="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required aria-describedby="login-pin-help">
        </label>
        <p class="small" id="login-pin-help">Gib den Code hier ein und klicke auf „Mit Code anmelden“. Er gilt 10 Minuten. Falls du keine E-Mail findest, schau auch im Spam-Ordner nach.</p>
        <button class="btn" type="submit">Mit Code anmelden</button>
        <button type="button" class="btn secondary" id="again">E-Mail-Adresse ändern oder neuen Code senden</button>`;
      form.elements.pin.focus();
      form.querySelector("#again").onclick = () => loginBox(next, registration);
    } else {
      await api("auth/verify", {
        method: "POST",
        body: JSON.stringify(values),
      });
      dialog.close();
      await load();
      if (registration) {
        if (!state.currentUserId) throw Error("Die E-Mail-Anmeldung konnte nicht bestätigt werden.");
        if (!state.data.seaEnabled) {
          flash("Dein E-Mail-Zugang ist aktiv. Die Kontoerstellung ist derzeit nicht verfügbar.");
          return;
        }
        if (state.data.myProfile?.linked || state.data.sea) {
          dialog.innerHTML = '<div class="dialog-inner"><h2>Du hast bereits ein Konto</h2><p>Deine E-Mail-Adresse ist mit einem SeaSpider-Konto verbunden. Melde dich mit diesem an. Deine Biere und Bewertungen bleiben erhalten.</p><div class="actions"><button class="btn" data-existing-account>Mit bestehendem Konto anmelden</button><button class="btn secondary" data-close>Schließen</button></div></div>';
          dialog.showModal();
          return;
        }
        return openConversion(true);
      }
      next?.();
    }
  });
}
async function seaLogin(next) {
  const result = await api("auth/sea", { method: "POST" });
  if (next) sessionStorage.setItem(API_BASE.href, JSON.stringify(next));
  location.assign(result.url);
}
function resumeLogin() {
  const url = new URL(location.href),
    status = url.searchParams.get("auth");
  if (!status) return;
  url.searchParams.delete("auth");
  history.replaceState(null, "", url);
  const next = JSON.parse(sessionStorage.getItem(API_BASE.href) || "null");
  sessionStorage.removeItem(API_BASE.href);
  if (status === "ok") {
    if (next?.request && beer(next.request)) openRequest(next.request);
    else if (next?.view) {
      if (next.profile) state.workbenchTab = "profile";
      setView(next.view);
    } else flash("Mit Konto angemeldet.");
    return;
  }
  const messages = {
    email_conflict:
      "Diese E-Mail-Adresse ist bereits einem anderen Konto zugeordnet. Melde dich dort an. Es wurden keine vorhandenen Daten zusammengeführt.",
    link: "Wenn du hier bereits ein E-Mail-Konto hast, melde dich per Anmeldecode an. Wähle in „Meine Daten“ die Anmeldung mit deinem bestehenden Konto. Die beiden E-Mail-Adressen müssen übereinstimmen.",
    permission:
      "Dein SeaSpider-Konto benötigt eine Freigabe für Probier mein Bier. Beantrage den Zugriff in SeaSpider.",
    state: "Anmeldung abgelaufen. Bitte erneut starten.",
    token:
      "Code-Austausch fehlgeschlagen. Client und Rücksprungadresse prüfen.",
    userinfo: "SeaSpider konnte das Profil nicht bestätigen.",
    discovery: "SeaSpider ist nicht erreichbar.",
  };
  dialog.innerHTML = `<div class="dialog-inner"><h2>Anmeldung fehlgeschlagen</h2><p>${esc(messages[status] || "Bitte erneut versuchen.")}</p><button class="btn" data-login>Erneut anmelden</button> <button class="btn secondary" data-close>Schließen</button></div>`;
  dialog.showModal();
}
async function showDashboard() {
  const d = await api("dashboard");
  if (hashView()) {
    const url = new URL(location.href); url.hash = ""; history.replaceState(null, "", url);
  }
  state.view = "dashboard";
  app.innerHTML = `<div class="view-head"><div><div class="kicker">SeaSpider · Meine Verkostungen</div><h2>Dashboard</h2></div><button class="btn" id="export">JSON exportieren</button></div>
 <div class="panel"><h3>${d.batches.length} Sude · ${d.received.length} erhaltene Bewertungen</h3><p>Entwicklung nach Brautag. Bei fehlendem Braudatum zählt das Einstelldatum.</p>
 <label>Rezeptreihe<select id="series"><option value="">Alle Sude</option>${[...new Set(d.batches.map((b) => b.recipeKey).filter(Boolean))].map((k) => `<option>${esc(k)}</option>`).join("")}</select></label>
 <div id="trend"></div></div>
 <div class="panel"><h3>Eigene Verkostungen · ${d.given.length}</h3>${d.given.map((r) => `<div class="request"><button class="btn secondary" data-detail="${esc(r.beerId)}">${esc(r.name)}</button> ${esc(r.createdAt.slice(0, 10))} · ${r.total}/50</div>`).join("")}</div>`;
  const select = document.querySelector("#series");
  select.onchange = () => {
    document.querySelector("#trend").innerHTML =
      d.batches
        .filter((b) => !select.value || b.recipeKey === select.value)
        .map(
          (b) =>
            `<div class="batch"><button class="btn secondary" data-detail="${esc(b.id)}">${esc(b.name)}</button><span>${esc(b.brewDate)} · n = ${b.n}</span>${b.n ? `<meter min="0" max="50" value="${b.avg}"></meter><b>${b.avg.toFixed(1)}/50</b>` : "Noch keine Bewertungen"}</div>`,
        )
        .join("") || "<p>Noch keine Sude eingestellt.</p>";
  };
  select.onchange();
  document.querySelector("#export").onclick = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }),
    );
    link.download = "verkostungen.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  app.scrollIntoView();
}

function profileHtml() {
  const d = state.data,
    profile = d.myProfile || {},
    address = profile.address || {};
  const field = (key, label, max, autocomplete) =>
    `<label>${label}<input name="${key}" maxlength="${max}" autocomplete="${autocomplete}" value="${esc(address[key] || "")}"></label>`;
  const privacyActions = `<section class="panel"><h3>Datenschutz und Sicherheit</h3><div class="actions"><button class="btn secondary" data-personal-export>Meine Daten exportieren</button><button class="btn secondary" data-manage-blocks>Blockierte Nutzer</button><button class="btn secondary" data-delete-account>App-Konto löschen</button></div></section>`;
  const email = `<label>E-Mail-Adresse<input readonly type="email" value="${esc(d.myEmail || "")}"></label>`;
  if (!d.sea) {
    return `<div class="panel">${email}</div>
    ${d.seaEnabled ? `<div class="panel">${profile.linked ? '<p>Du hast bereits ein Konto. Melde dich damit an, um alle Funktionen zu nutzen.</p><button class="btn secondary" data-existing-account>Mit Konto anmelden</button>' : '<p>Mit einem Konto kannst du dich künftig mit Benutzername und Kennwort oder mit Google anmelden und weitere Funktionen nutzen. Deine Biere und Bewertungen bleiben erhalten.</p><button class="btn acid" data-convert-account>In Konto umwandeln</button>'}</div>` : ""}${privacyActions}`;
  }
  return `<div class="panel"><form id="profileForm">${email}
  <label>Anzeigename<input required name="name" maxlength="60" autocomplete="nickname" value="${esc(profile.name || "")}"></label>
  <fieldset><legend>Adresse</legend><p class="small">Deine Adresse wird nicht öffentlich angezeigt. Sie dient nur einer späteren Kontaktaufnahme und ist ausschließlich für dich sichtbar.</p>
  ${field("street", "Straße", 120, "address-line1")}${field("houseNumber", "Hausnummer", 30, "address-line2")}${field("postalCode", "PLZ", 30, "postal-code")}${field("city", "Ort", 120, "address-level2")}${field("country", "Land", 100, "country-name")}</fieldset>
  <button class="btn acid" type="submit">Daten speichern</button></form></div>${privacyActions}`;
}
function mountProfile() {
  const form = document.querySelector("#profileForm");
  if (!form) return;
  onSubmit(form, async () => {
    await api("profile", {
      method: "PATCH",
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    await load();
    flash("Deine Daten wurden gespeichert.");
  });
}
function openConversion(registration = false) {
  dialog.innerHTML = `<div class="dialog-inner"><h2>${registration ? "SeaSpider-Konto erstellen" : "In Konto umwandeln"}</h2>${registration ? "<p>Deine E-Mail-Adresse ist bestätigt. Wähle jetzt deinen Benutzernamen und dein Kennwort.</p>" : ""}<p>Deine bisherigen Daten bleiben erhalten. Bei Registrierung mit Google wird die dort hinterlegte E-Mail-Adresse übernommen; eine abweichende bisherige E-Mail-Adresse wird ersetzt.</p><form id="conversionForm">
  <label>Benutzername<input required name="username" minlength="2" maxlength="64" autocomplete="username"></label>
  <label>Kennwort<input type="password" required name="password" minlength="15" maxlength="128" autocomplete="new-password"></label>
  <p class="small">Mindestens 15 Zeichen. Verwende eine lange, einzigartige Passphrase oder ein generiertes Kennwort. Leerzeichen sind erlaubt.</p>
  <label>Kennwort bestätigen<input type="password" required name="confirmation" minlength="15" maxlength="128" autocomplete="new-password"></label>
  <div class="actions"><button class="btn acid" type="submit">Konto erstellen</button><button type="button" class="btn secondary" data-close>Abbrechen</button></div></form>
  <div class="actions"><button type="button" class="btn secondary" data-google-register>Mit Google registrieren</button></div>
  <p class="small">Bereits ein Konto vorhanden? <button class="btn secondary" data-existing-account>Mit bestehendem Konto anmelden</button></p></div>`;
  dialog.showModal();
  const form = document.querySelector("#conversionForm");
  onSubmit(form, async () => {
    const values = Object.fromEntries(new FormData(form));
    if (values.password !== values.confirmation)
      throw Error("Die Kennwörter stimmen nicht überein.");
    const result = await api("auth/convert", {
      method: "POST",
      body: JSON.stringify(values),
    });
    form.reset();
    sessionStorage.setItem(
      API_BASE.href,
      JSON.stringify({ view: "mine", profile: true }),
    );
    location.assign(result.url);
  });
}

async function googleRegister() {
  const target = state.currentUserId
    ? { view: "mine", profile: true }
    : state.next;
  const result = await api("auth/google-register", { method: "POST" });
  if (target) sessionStorage.setItem(API_BASE.href, JSON.stringify(target));
  location.assign(result.url);
}

async function exportPersonalData() {
  const value = await api("profile/export");
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type:"application/json"}));
  const link = document.createElement("a"); link.href=url; link.download="probier-mein-bier-meine-daten.json"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function openAccountDelete() {
  dialog.innerHTML = `<div class="dialog-inner"><h2>App-Konto löschen</h2><p>Deine Biere, Fotos, eigenen Bewertungen, Ideen und Wünsche sowie persönlichen Daten werden gelöscht. Die Anfragen der Beteiligten bleiben ohne deine Kontaktdaten als Verlauf erhalten. Dein zentrales Konto bleibt bestehen. Für diesen Schritt ist eine Anmeldung in den letzten zehn Minuten erforderlich.</p><form id="deleteAccountForm"><label>Zur Bestätigung KONTO LÖSCHEN eingeben<input name="confirmation" required autocomplete="off"></label><div class="actions"><button class="btn" type="submit">Unwiderruflich löschen</button><button type="button" class="btn secondary" data-close>Abbrechen</button></div></form></div>`;
  if (!dialog.open) dialog.showModal();
  const form=document.querySelector("#deleteAccountForm");
  onSubmit(form,async()=>{
    await api("profile",{method:"DELETE",body:JSON.stringify(Object.fromEntries(new FormData(form)))});
    dialog.close(); reloadAfterSignout();
  });
}
async function manageBlocks() {
  const rows=await api("blocks");
  dialog.innerHTML=`<div class="dialog-inner"><h2>Blockierte Nutzer</h2>${rows.length ? rows.map(r=>`<div class="request"><span>${esc(r.name)}</span><button class="btn secondary" data-unblock-user="${esc(r.id)}">Sperre aufheben</button></div>`).join("") : "<p>Keine blockierten Nutzer.</p>"}<button class="btn secondary" data-close>Schließen</button></div>`;
  if (!dialog.open) dialog.showModal();
}
function openReport(id) {
  dialog.innerHTML=`<div class="dialog-inner"><h2>Bier melden</h2><form id="reportForm"><label>Grund der Meldung<textarea name="reason" maxlength="1000" required></textarea></label><p class="small">Bitte keine privaten Daten angeben. Die Administration prüft den Vorgang.</p><div class="actions"><button class="btn" type="submit">Meldung senden</button><button type="button" class="btn secondary" data-close>Abbrechen</button></div></form></div>`;
  if (!dialog.open) dialog.showModal();
  const form=document.querySelector("#reportForm");
  onSubmit(form, async()=> { await api("reports",{method:"POST",body:JSON.stringify({targetType:"beer",targetId:id,reason:form.elements.reason.value})});dialog.close();flash("Meldung eingegangen."); });
}
