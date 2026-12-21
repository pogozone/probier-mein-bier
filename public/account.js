function accountBar() {
  const d = state.data;
  const bar = document.querySelector('#account');
  bar.innerHTML = d.currentUserId
    ? `<span>${esc(user(d.currentUserId)?.name)} · ${d.sea ? 'SeaSpider' : 'E-Mail'}</span>
 ${d.sea ? '<button class="btn secondary" data-dashboard>Dashboard</button>' : d.seaEnabled ? '<button class="btn secondary" data-sea>SeaSpider verknüpfen</button>' : ''}
 <button class="btn secondary" data-logout>Abmelden</button>`
    : '<button class="btn" data-login>Anmelden</button>';
}
function loginBox(next) {
  const d = state.data;
  const emailForm = `
    <form id="login">
      <label>E-Mail-Adresse
        <input type="email" name="email" required autocomplete="email" aria-describedby="login-email-help">
      </label>
      <p class="small" id="login-email-help">Gib deine E-Mail-Adresse ein. Wir schicken dir einen sechsstelligen Anmeldecode. Gib ihn anschließend hier ein. Du brauchst kein Passwort.</p>
      <button class="btn" type="submit">Anmeldecode per E-Mail senden</button>
    </form>`;
  const unavailable = d.seaEnabled
    ? 'Die Anmeldung per E-Mail ist derzeit nicht verfügbar. Du kannst dich mit SeaSpider anmelden.'
    : 'Die Anmeldung per E-Mail ist derzeit nicht verfügbar. Bitte versuche es später erneut.';
  dialog.innerHTML = `<div class="dialog-inner"><h2>Anmelden</h2>
    ${d.mailEnabled ? emailForm : `<p>${unavailable}</p>`}
    ${
      d.seaEnabled
        ? `<hr><h3>SeaSpider</h3>
      <p class="small">Mit einem für Probier mein Bier freigegebenen SeaSpider-Konto erhältst du zusätzlich Zugriff auf alle Bewertungen und das Dashboard.</p>
      <div class="actions"><button class="btn secondary" data-sea>Mit SeaSpider anmelden</button>
      <a class="btn secondary" href="${esc(d.seaRegistrationUrl)}" target="_blank" rel="noopener noreferrer">Bei SeaSpider registrieren</a></div>
      <p class="small">Ein neues SeaSpider-Konto und der App-Zugang müssen freigegeben werden. Verwende danach hier „Mit SeaSpider anmelden“. Hast du bereits ein E-Mail-Konto in dieser App, melde dich zuerst per Code an und verknüpfe anschließend SeaSpider.</p>`
        : '<p class="small">SeaSpider ist momentan nicht eingerichtet.</p>'
    }
    <div class="actions"><button class="btn secondary" data-close>Schließen</button></div></div>`;
  dialog.showModal();
  const form = document.querySelector('#login');
  if (!form) return;
  onSubmit(form, async () => {
    const values = Object.fromEntries(new FormData(form));
    if (values.email) {
      await api('auth/pin', { method: 'POST', body: JSON.stringify(values) });
      form.innerHTML = `
        <p>Wir haben einen sechsstelligen Anmeldecode an <strong>${esc(values.email)}</strong> geschickt.</p>
        <label>Anmeldecode aus der E-Mail
          <input autocomplete="one-time-code" name="pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required aria-describedby="login-pin-help">
        </label>
        <p class="small" id="login-pin-help">Gib den Code hier ein und klicke auf „Mit Code anmelden“. Er gilt 10 Minuten. Falls du keine E-Mail findest, schau auch im Spam-Ordner nach.</p>
        <button class="btn" type="submit">Mit Code anmelden</button>
        <button type="button" class="btn secondary" id="again">E-Mail-Adresse ändern oder neuen Code senden</button>`;
      form.elements.pin.focus();
      form.querySelector('#again').onclick = () => loginBox(next);
    } else {
      await api('auth/verify', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      dialog.close();
      await load();
      next?.();
    }
  });
}
async function seaLogin(next) {
  const result = await api('auth/sea', { method: 'POST' });
  if (next) sessionStorage.setItem(API_BASE.href, JSON.stringify(next));
  location.assign(result.url);
}
function resumeLogin() {
  const url = new URL(location.href),
    status = url.searchParams.get('auth');
  if (!status) return;
  url.searchParams.delete('auth');
  history.replaceState(null, '', url);
  const next = JSON.parse(sessionStorage.getItem(API_BASE.href) || 'null');
  sessionStorage.removeItem(API_BASE.href);
  if (status === 'ok') {
    if (next?.request && beer(next.request)) openRequest(next.request);
    else if (next?.view) setView(next.view);
    else flash('Mit SeaSpider angemeldet.');
    return;
  }
  const messages = {
    link: 'Wenn du hier bereits ein E-Mail-Konto hast, melde dich per Anmeldecode an. Wähle anschließend „SeaSpider verknüpfen“. Die beiden E-Mail-Adressen müssen übereinstimmen.',
    permission:
      'Dein SeaSpider-Konto benötigt eine Freigabe für Probier mein Bier. Beantrage den Zugriff in SeaSpider.',
    state: 'Anmeldung abgelaufen. Bitte erneut starten.',
    token:
      'Code-Austausch fehlgeschlagen. Client und Rücksprungadresse prüfen.',
    userinfo: 'SeaSpider konnte das Profil nicht bestätigen.',
    discovery: 'SeaSpider ist nicht erreichbar.',
  };
  dialog.innerHTML = `<div class="dialog-inner"><h2>Anmeldung fehlgeschlagen</h2><p>${esc(messages[status] || 'Bitte erneut versuchen.')}</p><button class="btn" data-login>Erneut anmelden</button> <button class="btn secondary" data-close>Schließen</button></div>`;
  dialog.showModal();
}
async function showDashboard() {
  const d = await api('dashboard');
  state.view = 'dashboard';
  app.innerHTML = `<div class="view-head"><div><div class="kicker">SeaSpider · Meine Verkostungen</div><h2>Dashboard</h2></div><button class="btn" id="export">JSON exportieren</button></div>
 <div class="panel"><h3>${d.batches.length} Sude · ${d.received.length} erhaltene Bewertungen</h3><p>Entwicklung nach Brautag. Bei fehlendem Braudatum zählt das Einstelldatum.</p>
 <label>Rezeptreihe<select id="series"><option value="">Alle Sude</option>${[...new Set(d.batches.map((b) => b.recipeKey).filter(Boolean))].map((k) => `<option>${esc(k)}</option>`).join('')}</select></label>
 <div id="trend"></div></div>
 <div class="panel"><h3>Eigene Verkostungen · ${d.given.length}</h3>${d.given.map((r) => `<div class="request"><button class="btn secondary" data-detail="${esc(r.beerId)}">${esc(r.name)}</button> ${esc(r.createdAt.slice(0, 10))} · ${r.total}/50</div>`).join('')}</div>`;
  const select = document.querySelector('#series');
  select.onchange = () => {
    document.querySelector('#trend').innerHTML =
      d.batches
        .filter((b) => !select.value || b.recipeKey === select.value)
        .map(
          (b) =>
            `<div class="batch"><button class="btn secondary" data-detail="${esc(b.id)}">${esc(b.name)}</button><span>${esc(b.brewDate)} · n = ${b.n}</span>${b.n ? `<meter min="0" max="50" value="${b.avg}"></meter><b>${b.avg.toFixed(1)}/50</b>` : 'Noch keine Bewertungen'}</div>`,
        )
        .join('') || '<p>Noch keine Sude eingestellt.</p>';
  };
  select.onchange();
  document.querySelector('#export').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }),
    );
    link.download = 'verkostungen.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  app.scrollIntoView();
}
