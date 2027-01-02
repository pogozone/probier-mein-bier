const viewHashes = { market: "market", mine: "werkbank", ideas: "ideen", new: "bier-einstellen" };
const hashView = () => Object.keys(viewHashes).find(key => "#" + viewHashes[key] === location.hash);
const state = {
  data: null,
  view: hashView() || "market",
  workbenchTab: "beers",
  currentUserId: "",
  requestFilters: { incoming: "all", requests: "all" },
  search: "", availableOnly: false, workPage: 1,
};
const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>'"]/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#039;",
        '"': "&quot;",
      })[char],
  );

const money = (value) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(
    Number(value || 0),
  );
const user = (id) => state.data.users.find((item) => item.id === id);
const beer = (id) => state.data.beers.find((item) => item.id === id);
const reviewForRequest = (id) =>
  state.data.reviews.find((review) => review.requestId === id);

const API_BASE = new URL("./api/", document.baseURI);

async function api(url, options = {}) {
  const endpoint = String(url).replace(/^\/api\/?/, "");
  const requestUrl = new URL(endpoint, API_BASE);
  if (requestUrl.origin !== API_BASE.origin || !requestUrl.pathname.startsWith(API_BASE.pathname)) throw Error("Ungültige API-Adresse.");
  const response = await fetch(requestUrl, {
    ...options,
    headers: {
      "X-PMB": "1",
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => {
    throw Error(
      "Keine JSON-Antwort vom Server (HTTP " + response.status + ").",
    );
  });
  if (!response.ok) throw new Error(body.error || "Fehler");
  return body;
}

let bootstrapRevision = 0;
let marketTimer = null;
let marketRequest = null;
let marketDirty = false;

function marketFilter() {
  return { search: state.search, available: state.availableOnly };
}

function filterMatches(filter) {
  return filter.search === state.search && filter.available === state.availableOnly;
}

function bootstrapUrl(page, filter) {
  return "/api/bootstrap?" + new URLSearchParams({
    page, search: filter.search.trim(), available: filter.available ? "1" : "0", workPage: state.workPage,
  });
}

function cancelMarketSearch() {
  clearTimeout(marketTimer);
  marketTimer = null;
  marketRequest?.abort();
  marketRequest = null;
}

function applyBootstrap(data, filter) {
  state.data = data;
  state.currentUserId = data.currentUserId;
  marketDirty = !filterMatches(filter);
  accountBar();
  if (!state.currentUserId && !["market", "ideas"].includes(state.view)) state.view = "market";
  render();
}

async function load(page = state.data?.page || 1) {
  cancelMarketSearch();
  const revision = ++bootstrapRevision;
  const filter = marketFilter();
  const data = await api(bootstrapUrl(page, filter));
  if (revision !== bootstrapRevision) return;
  applyBootstrap(data, filter);
}

function marketPending(pending) {
  const results = document.querySelector("#marketResults");
  if (!results) return;
  results.setAttribute("aria-busy", String(pending));
  results.querySelectorAll("[data-page]").forEach(button => { button.disabled = pending; });
}

function queueMarketSearch(delay = 200) {
  cancelMarketSearch();
  marketDirty = true;
  marketPending(true);
  marketTimer = setTimeout(() => {
    marketTimer = null;
    void refreshMarket();
  }, delay);
}

async function refreshMarket() {
  if (state.view !== "market") return;
  const controller = new AbortController();
  marketRequest = controller;
  const revision = ++bootstrapRevision;
  const filter = marketFilter();
  try {
    const data = await api(bootstrapUrl(1, filter), { signal: controller.signal });
    if (controller.signal.aborted || revision !== bootstrapRevision || state.view !== "market" || !filterMatches(filter)) return;
    applyBootstrap(data, filter);
  } catch (error) {
    if (!controller.signal.aborted && revision === bootstrapRevision && state.view === "market") {
      document.querySelector("#marketResults")?.setAttribute("aria-busy", "false");
      flash(error.message);
    }
  } finally {
    if (marketRequest === controller) marketRequest = null;
  }
}

function onSubmit(form, handler) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.dataset.busy) return;
    form.dataset.busy = "1";
    form.querySelector("[role=alert]")?.remove();
    try {
      await handler(event);
    } catch (error) {
      const alert = document.createElement("div");
      alert.setAttribute("role", "alert");
      alert.textContent = error.message;
      form.append(alert);
      alert.scrollIntoView({ block: "nearest" });
    } finally {
      delete form.dataset.busy;
    }
  });
}

function flash(message) {
  const box = document.querySelector("#flash");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => {
    box.hidden = true;
  }, 2800);
}

function setView(view) {
  if (view !== "market") cancelMarketSearch();
  state.view = view;
  if (viewHashes[view]) {
    const url = new URL(location.href);
    url.hash = viewHashes[view];
    history.replaceState(null, "", url);
  }
  render();
  if (view === "ideas") app.scrollIntoView({ block: "start", behavior: "smooth" });
  else window.scrollTo({
    top: document.querySelector(".hero").offsetHeight,
    behavior: "smooth",
  });
}

function reloadAfterSignout() {
  // Avoid reopening a protected-view login dialog immediately after deliberate logout.
  if (["mine", "new"].includes(hashView())) {
    const url = new URL(location.href);
    url.hash = "";
    history.replaceState(null, "", url);
  }
  location.reload();
}

function exchangeLabel(type) {
  if (type === "free") return "Nichts – ehrliches Feedback reicht";
  if (type === "beer") return "Eigenes Bier im Austausch";
  return "Tausch nach Absprache";
}

function locationLabel(item) {
  const location = item.location || {};
  return [location.postalCode, location.city].filter(Boolean).join(" ");
}

function tags(item) {
  return `<div class="meta">
    <span class="tag">${esc(item.style)}</span>
    ${item.abv ? `<span class="tag">${esc(item.abv)} %</span>` : ""}
    ${item.originalGravity ? `<span class="tag">${esc(item.originalGravity)}</span>` : ""}
    <span class="tag">${esc(locationLabel(item) || "Ort offen")}</span>
    <span class="tag">${item.bottles} Fl.</span>
  </div>`;
}

function offerFacts(item) {
  return `<div class="offer-facts">
    <div><span>Abholung</span><b>${item.pickupAvailable ? esc(locationLabel(item)) : "nein"}</b></div>
    <div><span>Versand</span><b>${item.shippingAvailable ? money(item.shippingCost) : "nein"}</b></div>
    <div><span>Erwartet</span><b>${esc(exchangeLabel(item.exchangeType))}</b>${item.exchangeWanted ? `<small>${esc(item.exchangeWanted)}</small>` : ""}</div>
  </div>`;
}

function imageUrl(item, ref) {
  return new URL(
    "beers/" +
      encodeURIComponent(item.id) +
      "/images/" +
      encodeURIComponent(ref),
    API_BASE,
  ).href;
}
function beerPhotos(item, single = false) {
  const refs = (item.images || []).filter(Boolean);
  return refs.length
    ? '<div class="beer-photos">' +
        (single ? refs.slice(0, 1) : refs)
          .map(
            (ref) =>
              `<img loading="lazy" src="${esc(imageUrl(item, ref))}" alt="Foto von ${esc(item.name)}">`,
          )
          .join("") +
        "</div>"
    : "";
}
function beerCard(item) {
  const own = item.ownerId === state.currentUserId;
  const order = state.data.requests.find(
    (q) =>
      q.beerId === item.id &&
      q.requesterId === state.currentUserId &&
      !["declined", "cancelled"].includes(q.status) &&
      !q.archivedAt,
  );
  const available = item.available && Number(item.bottles) > 0;
  return `<article class="card ${available ? "" : "unavailable"}">
    ${item.reviewCount ? `<div class="score">${item.averageScore}/50<br><small>${item.reviewCount} ${item.reviewCount === 1 ? "Bewertung" : "Bewertungen"}</small></div>` : ""}
    <div class="kicker">${esc(item.owner?.name || "")} · ${item.hidden ? "verborgen" : available ? "verfügbar" : "nicht verfügbar"}</div>
    <h3>${esc(item.name)}</h3>
    ${beerPhotos(item, true)}
    ${tags(item)}
    <p>${esc(item.description || "Noch keine Beschreibung.")}</p>
    ${offerFacts(item)}
    <div class="actions">
      <button class="btn secondary" data-detail="${esc(item.id)}">${own && state.view === "mine" ? "Bewertungen meiner Biere" : "Ansehen"}</button>
      ${order ? `<span class="status">${esc(requestLabel(order))}</span>` : !own && available ? `<button class="btn acid" data-request="${esc(item.id)}">Will ich probieren</button>` : ""}
      ${own ? `<button class="btn secondary" data-edit="${esc(item.id)}">Bearbeiten</button><button class="btn" data-toggle="${esc(item.id)}" data-next="${!item.available}">${item.available ? "Nicht verfügbar machen" : "Verfügbar machen"}</button>${item.moderatedHidden ? '<span class="small">Durch Administration verborgen</span>' : `<button class="btn secondary" data-visibility="${esc(item.id)}" data-next="${!item.hidden}">${item.hidden ? "Einblenden" : "Verbergen"}</button>`}<button class="btn secondary" data-delete-beer="${esc(item.id)}">Löschen</button>` : ""}
    </div>
  </article>`;
}

function renderMarket() {
  if (!app.querySelector("#marketSearch")) {
    app.innerHTML = `<div class="view-head">
      <div><div class="kicker">Bierregal</div><h2>Alle eingestellten Biere</h2></div>
      <p id="marketCount"></p>
    </div>
    <form id="marketSearch" class="market-search" role="search">
      <label class="market-query">Biere suchen<input type="search" name="search" maxlength="80" placeholder="Bier, Stil oder Ort" value="${esc(state.search)}"></label>
      <label class="market-availability"><input type="checkbox" role="switch" name="available" ${state.availableOnly ? "checked" : ""}><span>Nur verfügbare Biere</span></label>
      <button type="button" class="btn secondary" data-reset-search>Zurücksetzen</button>
    </form>
    <div id="marketResults"></div>`;
    const form = app.querySelector("#marketSearch");
    const updateFilter = (delay) => {
      state.search = form.elements.search.value;
      state.availableOnly = form.elements.available.checked;
      queueMarketSearch(delay);
    };
    form.elements.search.addEventListener("input", () => updateFilter(200));
    form.elements.available.addEventListener("change", () => updateFilter(0));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      updateFilter(0);
    });
  }

  const beers = state.data.marketIds.map(beer).filter(Boolean);
  const availableCount = beers.filter(item => item.available && Number(item.bottles) > 0).length;
  app.querySelector("#marketCount").textContent =
    `${beers.length} Biere auf dieser Seite, davon ${availableCount} gerade verfügbar.${state.availableOnly ? "" : " Auch vergebene Sude bleiben sichtbar – nur anfragen kann man sie nicht."}`;
  app.querySelector("#marketResults").innerHTML = `<div class="grid">${beers.length ? beers.map(beerCard).join("") : '<div class="empty">' + (state.search.trim() || state.availableOnly ? "Keine passenden Biere gefunden." : "Noch kein Bier eingestellt.") + '</div>'}</div>
    <nav class="pager" aria-label="Bierregal">
    ${state.data.page > 1 ? '<button class="btn secondary" data-page="-1">Zurück</button>' : ""}
    Seite ${state.data.page}
    ${state.data.hasNext ? '<button class="btn" data-page="1">Weiter</button>' : ""}</nav>`;
  if (marketDirty && !marketTimer && !marketRequest) queueMarketSearch(0);
  marketPending(marketDirty);
}

function requestDescription(request) {
  const handover = request.handover === "shipping" ? "Versand" : "Abholung";
  return `<div class="request-meta"><span>${handover}</span>${request.offer ? `<span>Angebot: ${esc(request.offer)}</span>` : ""}</div>`;
}

function requestCategory(q) {
  if (q.archivedAt) return q.completed ? "reviewed" : "archived";
  if (q.completed) return "reviewed";
  if (["shipped", "handed_over"].includes(q.status)) return "open";
  if (q.status === "declined" || q.status === "cancelled") return q.status;
  return "new";
}
const requestLabels = {
  new: "Neu",
  open: "Offen",
  reviewed: "Bewertet",
  declined: "Abgelehnt",
  cancelled: "Zurückgezogen",
  archived: "Bier gelöscht",
};
function requestLabel(q) {
  return requestLabels[requestCategory(q)];
}
function dateLabel(value) {
  const d = new Date(value);
  return value && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("de-DE")
    : "";
}
function requestProgress(q) {
  const fulfilled = ["shipped", "handed_over"].includes(q.status);
  const event = q.status === "shipped" ? "verschickt" : "übergeben";
  const actions = {
    pending: "Anfrage gestellt",
    accepted: "Angenommen",
    declined: "Abgelehnt",
    cancelled: "Zurückgezogen",
    shipped: "Verschickt",
    handed_over: "Übergeben",
    undone: "Versand/Übergabe korrigiert",
    reviewed: "Bewertet",
    review_removed: "Bewertung gelöscht",
    pickup_reply: "Abholinformation aktualisiert",
    archived: "Bier gelöscht",
  };
  return `<div class="request-progress"><span class="status request-${requestCategory(q)}">${esc(requestLabel(q))}</span>${fulfilled ? `<div class="small">Das Bier wurde ${q.fulfilledAt ? "am " + esc(dateLabel(q.fulfilledAt)) + " " : ""}${event}.</div>` : ""}${q.archivedAt ? '<div class="small">Bier gelöscht · Vorgang archiviert.</div>' : ""}${q.status === "declined" && q.declineMessage ? `<p class="small">${esc(q.declineMessage)}</p>` : ""}
    <details class="request-history"><summary>Verlauf</summary><ul>${(q.history || []).map((h) => `<li>${esc(dateLabel(h.at))} · ${esc(actions[h.status] || h.status)}</li>`).join("")}</ul></details></div>`;
}
function requestContacts(q) {
  if (q.contactPurgedAt) return '<p class="small">Kontaktdaten wurden zum Schutz der Privatsphäre gelöscht.</p>';
  const a = q.shippingAddress;
  if (q.handover === "shipping")
    return a
      ? `<details class="request-contact"><summary>Versandadresse</summary><div>${esc(a.name)}<br>${esc(a.street)}<br>${esc(a.postalCode)} ${esc(a.city)}<br>${esc(a.country)}</div></details>`
      : '<div class="small">Keine Versandadresse hinterlegt (Altanfrage).</div>';
  return `<details class="request-contact"><summary>Abholinformationen</summary><p><strong>Anfrage:</strong> ${esc(q.pickupNote || "Wann und wo kann ich das Bier abholen?")}</p>${q.pickupReply ? `<p><strong>Antwort:</strong> ${esc(q.pickupReply)}</p>` : ""}</details>`;
}
function reviewLink(q) {
  return !q.archivedAt && q.completed && q.reviewId
    ? `<button class="btn secondary" data-detail="${esc(q.beerId)}" data-focus-review="${esc(q.reviewId)}">Bier und Bewertung ansehen</button>`
    : "";
}
function requestActions(q) {
  if (q.archivedAt || q.completed) return reviewLink(q);
  if (["shipped", "handed_over"].includes(q.status))
    return `<button class="btn secondary" data-status="${esc(q.id)}" data-value="undo">Bestätigung korrigieren</button>`;
  if (!["pending", "accepted"].includes(q.status)) return "";
  const shipping = q.handover === "shipping";
  const item = beer(q.beerId);
  return `${!item?.hidden && Number(item?.bottles) > 0 ? `<button class="btn acid" data-status="${esc(q.id)}" data-value="${shipping ? "shipped" : "handed_over"}">${shipping ? "Bier verschickt" : "Bier übergeben"}</button>` : ""}${!shipping ? `<button class="btn secondary" data-pickup-reply="${esc(q.id)}">Abholinformation ${q.pickupReply ? "bearbeiten" : "senden"}</button>` : ""}<button class="btn secondary" data-decline-request="${esc(q.id)}">Ablehnen</button>`;
}
function requestFilter(rows, tab) {
  const chosen = state.requestFilters[tab];
  return `<label class="request-filter">Status<select data-request-filter="${tab}"><option value="all">Alle (${rows.length})</option>${Object.entries(
    requestLabels,
  )
    .map(
      ([key, label]) =>
        `<option value="${key}" ${chosen === key ? "selected" : ""}>${label} (${rows.filter((q) => requestCategory(q) === key).length})</option>`,
    )
    .join("")}</select></label>`;
}
function filterRequests(rows, tab) {
  return rows.filter(
    (q) =>
      state.requestFilters[tab] === "all" ||
      requestCategory(q) === state.requestFilters[tab],
  );
}
function openPickupReply(id) {
  const q = state.data.requests.find((x) => x.id === id);
  dialog.innerHTML = `<div class="dialog-inner"><h2>Abholinformation</h2><form id="pickupReplyForm"><label>Wann und wo kann das Bier abgeholt werden?<textarea name="message" maxlength="2000" required>${esc(q.pickupReply || "")}</textarea></label><div class="actions"><button class="btn acid">Speichern und benachrichtigen</button><button type="button" class="btn secondary" data-close>Abbrechen</button></div></form></div>`;
  dialog.showModal();
  onSubmit(document.querySelector("#pickupReplyForm"), async (event) => {
    const message = new FormData(event.currentTarget).get("message");
    const result = await api("requests/" + id, {
      method: "PATCH",
      body: JSON.stringify({ status: "pickup_reply", message }),
    });
    dialog.close();
    await load();
    flash(
      result.notified
        ? "Abholinformation gespeichert und Anfrager benachrichtigt."
        : "Abholinformation gespeichert. E-Mail fehlgeschlagen.",
    );
  });
}

function renderMine() {
  const mine = state.data.beers.filter(
    (item) => item.ownerId === state.currentUserId,
  );
  const incoming = state.data.requests.filter(
    (q) =>
      q.ownerId === state.currentUserId || mine.some((b) => b.id === q.beerId),
  );
  const outgoing = state.data.requests.filter(
    (q) => q.requesterId === state.currentUserId,
  );
  const tabs = {
    beers: "Meine Biere",
    reviews: "Meine Bewertungen",
    requests:
      "Meine Anfragen" +
      (outgoing.filter((q) => requestCategory(q) === "open").length
        ? " (" +
          outgoing.filter((q) => requestCategory(q) === "open").length +
          ")"
        : ""),
    incoming:
      "Anfragen an mich" +
      (incoming.filter((q) => requestCategory(q) === "new").length
        ? " (" +
          incoming.filter((q) => requestCategory(q) === "new").length +
          ")"
        : ""),
    profile: "Meine Daten",
    ...(state.data.admin ? { admin: "Administration" } : {}),
  };
  if (state.workbenchTab === "admin" && !state.data.admin)
    state.workbenchTab = "beers";
  const empty = (text) => `<div class="empty">${text}</div>`;
  let content = "";
  switch (state.workbenchTab) {
    case "admin":
      content = '<section id="admin-area"></section>';
      break;
    case "reviews":
      content =
        state.data.reviews
          .map(
            (r) =>
              `<div class="panel"><h3>${esc(beer(r.beerId)?.name)}</h3><button class="btn secondary" data-detail="${esc(r.beerId)}">Bier ansehen</button>${reviewHtml({ ...r, reviewer: user(state.currentUserId) })}</div>`,
          )
          .join("") || empty("Noch keine Bewertungen.");
      break;
    case "requests":
      content =
        requestFilter(outgoing, "requests") +
        (filterRequests(outgoing, "requests")
          .map(
            (q) =>
              `<div class="request"><div><b>${esc(beer(q.beerId)?.name || q.beerName || "Gelöschtes Bier")}</b><div class="small">von ${esc(user(beer(q.beerId)?.ownerId || q.ownerId)?.name)}</div>${requestDescription(q)}<div class="small">${esc(q.message)}</div>${requestContacts(q)}${requestProgress(q)}</div><div class="actions">${q.archivedAt ? "" : q.completed ? reviewLink(q) : `<button class="btn secondary" data-detail="${esc(q.beerId)}">Bier ansehen</button>`}${!q.archivedAt && ["accepted", "shipped", "handed_over"].includes(q.status) ? `<button class="btn acid" data-review="${esc(q.id)}">${q.completed ? "Bewertung bearbeiten" : "Bewertung schreiben"}</button>` : ""}${!q.archivedAt && !q.completed && ["pending", "accepted"].includes(q.status) ? `<button class="btn secondary" data-status="${esc(q.id)}" data-value="cancelled">Anfrage zurückziehen</button>` : ""}</div></div>`,
          )
          .join("") || empty("Keine Anfragen in dieser Auswahl."));
      break;
    case "incoming":
      content =
        requestFilter(incoming, "incoming") +
        (filterRequests(incoming, "incoming")
          .map(
            (q) =>
              `<div class="request"><div><b>${esc(user(q.requesterId)?.name)}</b> möchte <b>${esc(beer(q.beerId)?.name || q.beerName || "Gelöschtes Bier")}</b> probieren.${requestDescription(q)}<div class="small">${esc(q.message || "Keine Nachricht.")}</div>${requestContacts(q)}${requestProgress(q)}</div><div class="actions">${requestActions(q)}</div></div>`,
          )
          .join("") || empty("Keine Anfragen in dieser Auswahl."));
      break;
    case "profile":
      content = profileHtml();
      break;
    default:
      content = `<div class="grid">${mine.map(beerCard).join("") || empty("Du hast noch kein Bier eingestellt.")}</div>`;
  }
  app.innerHTML = `<div class="view-head"><h2>Werkbank</h2></div><nav class="workbench-tabs" aria-label="Werkbank">${Object.entries(
    tabs,
  )
    .map(
      ([key, label]) =>
        `<button class="btn secondary" aria-pressed="${state.workbenchTab === key}" data-workbench="${key}">${label}</button>`,
    )
    .join("")}</nav>${content}${["reviews","requests","incoming"].includes(state.workbenchTab) ? `<nav class="pager" aria-label="Anfragen und Bewertungen">${state.workPage > 1 ? '<button class="btn secondary" data-work-page="-1">Zurück</button>' : ""} Seite ${state.workPage} ${state.data.workHasNext ? '<button class="btn secondary" data-work-page="1">Weiter</button>' : ""}</nav>` : ""}`;
  if (state.workbenchTab === "admin") mountAdmin();
  if (state.workbenchTab === "profile") mountProfile();
}

function openDeclineRequest(id) {
  dialog.innerHTML = `<div class="dialog-inner"><h2>Anfrage ablehnen</h2><p>Die anfragende Person erhält eine E-Mail. Ohne eigene Nachricht lautet sie: Es tut uns leid, aber das Bier steht nicht mehr zur Verfügung.</p><form id="declineRequestForm"><label>Nachricht (optional)<textarea name="message" maxlength="2000"></textarea></label><div class="actions"><button class="btn acid">Anfrage ablehnen</button><button type="button" class="btn secondary" data-close>Abbrechen</button></div></form></div>`;
  dialog.showModal();
  onSubmit(document.querySelector("#declineRequestForm"), async (event) => {
    const message = new FormData(event.currentTarget).get("message");
    const result = await api("requests/" + id, {
      method: "PATCH",
      body: JSON.stringify({ status: "declined", message }),
    });
    dialog.close();
    await load();
    flash(
      result.notified
        ? "Anfrage abgelehnt und Nachricht versendet."
        : "Anfrage abgelehnt. Die E-Mail konnte nicht versendet werden.",
    );
  });
}

function photoField(edit, i) {
  const ref = edit?.images?.[i - 1];
  return `<div class="photo-field"><label>Bild ${i}<input type="file" name="imageFile${i}" accept="image/jpeg,image/png,image/webp"></label>${ref ? `<img src="${esc(imageUrl(edit, ref))}" alt="Aktuelles Bild ${i}"><label><input type="checkbox" name="removeImage${i}"> Bild entfernen</label>` : ""}</div>`;
}
function fileData(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw Error("Nur JPEG, PNG und WebP sind erlaubt.");
  if (file.size > 5 * 1024 * 1024) throw Error("Maximal 5 MB je Bild.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error("Bild konnte nicht gelesen werden."));
    reader.readAsDataURL(file);
  });
}

function renderNew(edit) {
  const currentUser = user(state.currentUserId) || {};
  app.innerHTML = `<div class="view-head">
    <div><div class="kicker">Neuer Sud</div><h2>Bier einstellen</h2></div>
    <p>PLZ/Ort werden öffentlich gezeigt. Eine konkrete Abholadresse gehört bewusst nicht in die Bierübersicht.</p>
  </div>

  <form id="beerForm" class="panel">
    <div class="two-col">
      <label>Name<input name="name" required placeholder="z. B. Hopfenhieb"></label>
      <label>Bierstil<input name="style" required placeholder="z. B. Hazy IPA"></label>
    </div>
    <div class="three-col">
      <label>Rezeptreihe<input name="recipeKey" placeholder="z. B. Melonaut"></label>
      <label>Stilziel · gewünschte Aromen<input name="styleTarget" placeholder="z. B. Melone, Zitrus"></label>
    </div>
    <p class="small">Optional. Gleiche Rezeptreihe verbindet deine Sude. Das Stilziel ist für dich und berechtigte SeaSpider-Nutzer sichtbar.</p>
    <div class="three-col">
      <label>Braudatum<input type="date" name="brewDate"></label>
      <label>PLZ<input name="postalCode" required inputmode="numeric" value="${esc(currentUser.postalCode || "")}" placeholder="80803"></label>
      <label>Ort<input name="city" required value="${esc(currentUser.city || "")}" placeholder="München"></label>
    </div>
    <div class="two-col">
      <label>Alkohol %<input name="abv" inputmode="decimal" placeholder="6.0"></label>
      <label>Stammwürze<input name="originalGravity" placeholder="15.0 °P"></label>
    </div>
    <label>Beschreibung<textarea name="description" placeholder="Was soll der Reviewer wissen?"></textarea></label>
    <label>Verfügbare Flaschen<input type="number" min="0" name="bottles" value="2"></label>

    <fieldset>
      <legend>Übergabe</legend>
      <div class="checks">
        <label><input type="checkbox" name="pickupAvailable" checked> Abholung in PLZ/Ort</label>
        <label><input type="checkbox" name="shippingAvailable" id="shippingAvailable"> Versand möglich</label>
      </div>
      <label id="shippingCostLabel" class="muted-field">Versandkosten €<input name="shippingCost" id="shippingCost" type="number" min="0" step="0.01" placeholder="6.99" disabled></label>
    </fieldset>

    <fieldset>
      <legend>Austausch</legend>
      <label>Was erwartest du?
        <select name="exchangeType">
          <option value="free">Nichts – ehrliches Feedback reicht</option>
          <option value="beer" selected>Eigenes Bier im Austausch</option>
          <option value="agreement">Nach Absprache</option>
        </select>
      </label>
      <label>Zusätzlicher Hinweis<textarea name="exchangeWanted" placeholder="z. B. Am liebsten Lager oder Pale Ale."></textarea></label>
    </fieldset>

    <fieldset><legend>Bilder (optional)</legend><p class="small">Bis zu zwei Bilder, JPEG, PNG oder WebP, jeweils maximal 5 MB. Ein neu ausgewähltes Bild ersetzt das bisherige Bild im gleichen Feld.</p><div class="two-col">${photoField(edit, 1)}${photoField(edit, 2)}</div></fieldset>
    <div class="checks"><label><input type="checkbox" name="available" checked> Für Review verfügbar</label></div>
    <button class="btn acid">Bier einstellen</button>
  </form>`;

  const shippingToggle = document.querySelector("#shippingAvailable");
  const shippingCost = document.querySelector("#shippingCost");
  const shippingCostLabel = document.querySelector("#shippingCostLabel");
  const syncShipping = () => {
    shippingCost.disabled = !shippingToggle.checked;
    shippingCost.required = shippingToggle.checked;
    shippingCostLabel.classList.toggle("muted-field", !shippingToggle.checked);
  };
  shippingToggle.addEventListener("change", syncShipping);
  if (edit) {
    const form = document.querySelector("#beerForm");
    for (const [key, value] of Object.entries({ ...edit, ...edit.location })) {
      const input = form.elements.namedItem(key);
      if (!input) continue;
      if (input.type === "checkbox") input.checked = !!value;
      else input.value = value ?? "";
    }
    form.dataset.id = edit.id;
    form.dataset.stockVersion = String(edit.stockVersion ?? 0);
    form.querySelector("button").textContent = "Änderungen speichern";
    app.querySelector("h2").textContent = "Bier bearbeiten";
  }
  syncShipping();

  onSubmit(document.querySelector("#beerForm"), submitBeer);
}

async function submitBeer(event) {
  event.preventDefault();
  const fd = new FormData(event.currentTarget);
  const id = event.currentTarget.dataset.id;
  const stockVersion = Number(event.currentTarget.dataset.stockVersion);
  const images = {};
  for (let i = 1; i <= 2; i++) {
    const file = fd.get("imageFile" + i);
    if (file?.size) images["image" + i] = await fileData(file);
    else if (fd.has("removeImage" + i)) images["image" + i] = null;
  }
  await api(id ? "beers/" + id : "beers", {
    method: id ? "PATCH" : "POST",
    body: JSON.stringify({
      ...images,
      name: fd.get("name"),
      style: fd.get("style"),
      recipeKey: fd.get("recipeKey"),
      styleTarget: fd.get("styleTarget"),
      brewDate: fd.get("brewDate"),
      postalCode: fd.get("postalCode"),
      city: fd.get("city"),
      abv: fd.get("abv"),
      originalGravity: fd.get("originalGravity"),
      description: fd.get("description"),
      bottles: fd.get("bottles"),
      ...(id ? { stockVersion } : {}),
      pickupAvailable: fd.has("pickupAvailable"),
      shippingAvailable: fd.has("shippingAvailable"),
      shippingCost: fd.get("shippingCost"),
      exchangeType: fd.get("exchangeType"),
      exchangeWanted: fd.get("exchangeWanted"),
      available: fd.has("available"),
    }),
  });

  flash("Bier gespeichert.");
  state.workbenchTab = "beers";
  await load();
  setView("mine");
}

function openRequest(beerId) {
  const item = beer(beerId);
  const handoverOptions = [
    item.pickupAvailable
      ? `<option value="pickup">Abholung in ${esc(locationLabel(item))}</option>`
      : "",
    item.shippingAvailable
      ? `<option value="shipping">Versand · ${money(item.shippingCost)}</option>`
      : "",
  ].join("");

  dialog.innerHTML = `<div class="dialog-inner">
    <div class="kicker">Will ich probieren</div>
    <h2>${esc(item.name)}</h2>
    ${offerFacts(item)}
    <form id="requestForm">
      <label>Wie möchtest du das Bier bekommen?<select name="handover">${handoverOptions}</select></label>
      <fieldset id="shipping-contact" hidden><legend>Versandadresse</legend>
        <label>Name<input name="shippingName" autocomplete="name" maxlength="150"></label>
        <label>Straße und Hausnummer<input name="shippingStreet" autocomplete="street-address" maxlength="200"></label>
        <div class="two-col"><label>Postleitzahl<input name="shippingPostalCode" autocomplete="postal-code" maxlength="30"></label><label>Ort<input name="shippingCity" autocomplete="address-level2" maxlength="100"></label></div>
        <label>Land<input name="shippingCountry" autocomplete="country-name" value="Deutschland" maxlength="100"></label>
      </fieldset>
      <fieldset id="pickup-contact"><legend>Abholung</legend><label>Wann und wo kann ich das Bier abholen?<textarea name="pickupNote" maxlength="2000" placeholder="Optional: ergänze deine Wünsche zum Abholtermin."></textarea></label></fieldset>
      <p class="small">Adresse und Abholinformationen sind nur für dich und den Brauer sichtbar.</p>
      <label>Was bietest du im Austausch?<textarea name="offer" placeholder="z. B. Eine Flasche meines Pale Ale. Bei kostenlosem Feedback kann das Feld leer bleiben."></textarea></label>
      <label>Nachricht<textarea name="message" placeholder="Kurze Nachricht an den Brauer …"></textarea></label>
      <div class="actions"><button class="btn acid">Anfrage senden</button><button class="btn secondary" type="button" data-close>Abbrechen</button></div>
    </form>
  </div>`;
  dialog.showModal();

  const form = document.querySelector("#requestForm");
  const syncContact = () => {
    const shipping = form.elements.handover.value === "shipping";
    const ship = form.querySelector("#shipping-contact"),
      pickup = form.querySelector("#pickup-contact");
    ship.hidden = !shipping;
    ship.disabled = !shipping;
    pickup.hidden = shipping;
    pickup.disabled = shipping;
    ship
      .querySelectorAll("input")
      .forEach((input) => (input.required = shipping));
  };
  form.elements.handover.addEventListener("change", syncContact);
  syncContact();
  onSubmit(form, async (event) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const result = await api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        beerId,

        handover: fd.get("handover"),
        ...Object.fromEntries(
          [
            "shippingName",
            "shippingStreet",
            "shippingPostalCode",
            "shippingCity",
            "shippingCountry",
            "pickupNote",
          ]
            .filter((key) => fd.has(key))
            .map((key) => [key, fd.get(key)]),
        ),
        offer: fd.get("offer"),
        message: fd.get("message"),
      }),
    });
    dialog.close();
    flash(
      result.notified
        ? "Anfrage gesendet."
        : "Anfrage gespeichert. Die E-Mail konnte nicht versendet werden.",
    );
    await load();
  });
}

function reviewAccessHint(detail) {
  if (!detail.reviewsHidden) return "";
  if (!state.currentUserId)
    return '<div class="empty">Melde dich an, um Bewertungen zu sehen. Wenn du auch die Bewertungen anderer lesen möchtest, brauchst du ein Konto.</div>';
  if (!state.data.sea)
    return '<div class="empty">Mit deiner E-Mail-Anmeldung siehst du bei fremden Bieren nur deine eigene Bewertung. Mit einem Konto kannst du auch die Bewertungen anderer lesen.</div>';
  return '<div class="empty"><p>Du hast dieses Bier angefragt, aber noch nicht bewertet. Deshalb siehst du die Bewertungen anderer gerade nicht.</p><p>So werden die Bewertungen sichtbar:</p><ol><li>Warte, bis der Brauer den Versand oder die Übergabe bestätigt hat.</li><li>Öffne „Meine Anfragen“ und klicke auf „Bewertung schreiben“.</li><li>Bewerte das Bier und speichere. Jetzt siehst du alle Bewertungen.</li></ol><p>Auch wenn deine Anfrage abgelehnt wird oder du sie zurückziehst, sind die Bewertungen wieder sichtbar.</p><button class="btn secondary" data-my-requests>Zu meinen Anfragen</button></div>';
}

function canPrintReport(detail) {
  return Boolean(state.currentUserId && detail?.reviews?.length);
}

async function openDetail(beerId, focusReview) {
  const detail = await api(`/api/beers/${encodeURIComponent(beerId)}`);
  const item = detail.beer;
  state.detail = detail;

  dialog.innerHTML = `<div class="dialog-inner">
    <div class="kicker">${esc(item.owner?.name)} · ${esc(item.style)}</div>
    <h2>${esc(item.name)}</h2>
    ${beerPhotos(item)}
    ${tags(item)}
    <p>${esc(item.description || "Noch keine Beschreibung.")}</p>
    ${offerFacts(item)}
    <h3>${item.ratingsHidden ? (detail.reviews.length ? "Deine Bewertung" : "Bewertungen ausgeblendet") : item.reviewCount ? `${item.averageScore}/50 aus ${item.reviewCount} ${item.reviewCount === 1 ? "Bewertung" : "Bewertungen"}` : "Noch keine Bewertungen"}</h3>
    ${sensoryHtml(detail.sensory, detail.reviews, item.styleTarget)}
    ${historyHtml(detail.history)}
    ${detail.reviews.length ? detail.reviews.map(reviewHtml).join("") : ""}
    ${reviewAccessHint(detail)}
    <div class="actions">${state.currentUserId && item.ownerId !== state.currentUserId ? `<button class="btn secondary" data-report-beer="${esc(item.id)}">Bier melden</button><button class="btn secondary" data-block-user="${esc(item.ownerId)}">Brauer blockieren</button>` : ""}${canPrintReport(detail) ? '<button class="btn secondary" data-print-report>Verkostungsbericht drucken / PDF</button>' : ""}<button class="btn secondary" data-close>Schließen</button></div>
  </div>`;
  if (!dialog.open) dialog.showModal();
  if (focusReview) {
    const row = [...dialog.querySelectorAll("[data-review-id]")].find(
      (el) => el.dataset.reviewId === focusReview,
    );
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "start" });
    }
  }
}

function reviewHtml(review) {
  return `<div class="review" tabindex="-1" data-review-id="${esc(review.id)}">
    ${review.reviewerId === state.currentUserId ? `<div class="actions"><button class="btn secondary" data-revise="${esc(review.id)}">Bearbeiten</button><button class="btn secondary" data-remove="${esc(review.id)}">Löschen</button></div>` : ""}
    <div class="review-score">${review.total}/50</div>
    <div class="small">${esc(review.reviewer?.name || "Reviewer")}</div>
    <div class="breakdown">
      <div>Aussehen<b>${review.appearance}/5</b></div>
      <div>Aroma<b>${review.aroma}/10</b></div>
      <div>Geschmack<b>${review.flavor}/20</b></div>
      <div>Mundgefühl<b>${review.mouthfeel}/5</b></div>
      <div>Gesamt<b>${review.overall}/10</b></div>
    </div>
    ${Object.entries({
      appearance: "Aussehen",
      aroma: "Aroma",
      flavor: "Geschmack",
      mouthfeel: "Mundgefühl",
    })
      .map(([key, title]) =>
        review.notes?.[key]
          ? `<p><b>${title}</b> ${esc(review.notes[key])}</p>`
          : "",
      )
      .join("")}
    ${review.notes?.overall ? `<p>${esc(review.notes.overall)}</p>` : ""}
    ${review.notes?.nextBatch ? `<div class="next-batch"><b>Beim nächsten Sud:</b><br>${esc(review.notes.nextBatch)}</div>` : ""}
  </div>`;
}

function openReview(requestId, edit) {
  const request = state.data.requests.find((item) => item.id === requestId);
  const item = beer(request.beerId);
  const field = (key, label, max) =>
    `<div class="score-input"><label>${label}<textarea name="note_${key}" placeholder="Kurze Notiz"></textarea></label><label>Punkte / ${max}<input name="${key}" type="number" min="0" max="${max}" required></label></div>`;

  dialog.innerHTML = `<div class="dialog-inner">
    <div class="kicker">Bier bewerten</div>
    <h2>${esc(item.name)}</h2>
    <p>Bewerte das Bier nach deinem eigenen Eindruck.</p>
    <form id="reviewForm">
      ${field("appearance", "Aussehen", 5)}
      ${field("aroma", "Aroma", 10)}
      ${field("flavor", "Geschmack", 20)}
      ${field("mouthfeel", "Mundgefühl", 5)}
      ${field("overall", "Gesamteindruck", 10)}
      <label>Aromen, durch Komma getrennt<input name="descriptors" placeholder="Pfirsich, Honig, Zitrus"></label>
      <label>Vermutete Bierfehler, durch Komma getrennt<input name="faults" placeholder="Optional"></label>
      <label>Was würdest du beim nächsten Sud ändern?<textarea name="nextBatch"></textarea></label>
      <div class="actions"><button class="btn acid">Bewertung speichern</button><button class="btn secondary" type="button" data-close>Abbrechen</button></div>
    </form>
  </div>`;
  dialog.showModal();

  if (edit) {
    const form = document.querySelector("#reviewForm");
    for (const input of form.elements)
      if (input.name)
        input.value = input.name.startsWith("note_")
          ? edit.notes?.[input.name.slice(5)] || ""
          : (edit[input.name] ?? edit.notes?.[input.name] ?? "");
    form.querySelector(".acid").textContent = "Änderungen speichern";
  }
  onSubmit(document.querySelector("#reviewForm"), async (event) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const payload = {
      requestId,

      appearance: fd.get("appearance"),
      aroma: fd.get("aroma"),
      flavor: fd.get("flavor"),
      mouthfeel: fd.get("mouthfeel"),
      overall: fd.get("overall"),
      notes: {
        appearance: fd.get("note_appearance"),
        aroma: fd.get("note_aroma"),
        flavor: fd.get("note_flavor"),
        mouthfeel: fd.get("note_mouthfeel"),
        overall: fd.get("note_overall"),
        descriptors: fd.get("descriptors"),
        faults: fd.get("faults"),
        nextBatch: fd.get("nextBatch"),
      },
    };
    await api(edit ? "reviews/" + edit.id : "reviews", {
      method: edit ? "PATCH" : "POST",
      body: JSON.stringify(payload),
    });
    dialog.close();
    flash("Bewertung gespeichert.");
    await load();
    await openDetail(request.beerId);
  });
}

function render() {
  if (!state.data) return;
  document.querySelectorAll(".nav-link[data-view]").forEach(link => {
    const active = link.dataset.view === state.view;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (state.view === "ideas") void renderIdeas(true);
  if (state.view === "market") renderMarket();
  if (state.view === "mine") renderMine();
  if (state.view === "new") renderNew();
}

document.addEventListener("click", async (event) => {
  const target = event.target.closest("button, a[data-view]");
  if (target?.tagName === "A") {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
  }
  if (!target) return;

  try {
    const d = target.dataset;
    if ("login" in d) {
      state.next = null;
      return loginBox();
    }
    if ("ideaLogin" in d) {
      state.next = { view: "ideas" };
      return loginBox(() => setView("ideas"));
    }
    if ("ideaRetry" in d) return await renderIdeas();
    if ("emailRegister" in d) return loginBox(null, true);
    if ("loginBack" in d) return loginBox(() => {
      if (state.next?.request) openRequest(state.next.request);
      else if (state.next?.view) setView(state.next.view);
    });
    if ("googleRegister" in d) return await googleRegister();
    if ("convertAccount" in d) return openConversion();
    if ("existingAccount" in d)
      return await seaLogin({ view: "mine", profile: true });
    if ("sea" in d)
      return await seaLogin(state.currentUserId ? null : state.next);
    if ("logout" in d) {
      await api("auth/logout", { method: "POST" });
      reloadAfterSignout();
      return;
    }
    if ("dashboard" in d) return await showDashboard();
    if ("resetSearch" in d) {
      state.search = "";
      state.availableOnly = false;
      const form = app.querySelector("#marketSearch");
      if (form) { form.elements.search.value = ""; form.elements.available.checked = false; }
      return queueMarketSearch(0);
    }
    if (d.workPage) { state.workPage += Number(d.workPage); return await load(); }
    if ("personalExport" in d) return await exportPersonalData();
    if ("deleteAccount" in d) return openAccountDelete();
    if ("manageBlocks" in d) return await manageBlocks();
    if (d.unblockUser) { await api("blocks/" + encodeURIComponent(d.unblockUser), {method:"DELETE"}); return await manageBlocks(); }
    if (d.blockUser) {
      if (!confirm("Diesen Brauer blockieren? Neue gegenseitige Anfragen sind dann nicht mehr möglich.")) return;
      await api("blocks",{method:"POST",body:JSON.stringify({userId:d.blockUser})});
      if (dialog.open) dialog.close(); return flash("Brauer blockiert. Du kannst die Sperre in Meine Daten aufheben.");
    }
    if (d.reportBeer) return openReport(d.reportBeer);
    if ("printReport" in d) {
      if (dialog.open && canPrintReport(state.detail)) window.print();
      return;
    }
    if (
      !state.currentUserId &&
      (d.request || d.view === "new" || d.view === "mine")
    ) {
      state.next = { request: d.request, view: d.view };
      return loginBox(() =>
        d.request ? openRequest(d.request) : setView(d.view),
      );
    }
    if ("myRequests" in d) {
      if (dialog.open) dialog.close();
      state.workbenchTab = "requests";
      state.requestFilters.requests = "all";
      state.workPage = 1;
      await load();
      return setView("mine");
    }
    if (d.workbench) {
      state.workbenchTab = d.workbench;
      if (state.workPage !== 1) { state.workPage = 1; return await load(); }
      return renderMine();
    }
    if (d.declineRequest) return openDeclineRequest(d.declineRequest);
    if (d.pickupReply) return openPickupReply(d.pickupReply);
    if (d.visibility) {
      const hidden = d.next === "true";
      await api("beers/" + d.visibility + "/visibility", {
        method: "PATCH",
        body: JSON.stringify({ hidden }),
      });
      await load();
      return flash(
        hidden
          ? "Bier und Bewertungen verborgen."
          : "Bier und Bewertungen wieder sichtbar.",
      );
    }
    if (d.deleteBeer) {
      if (
        !confirm(
          "Bier samt Bildern und Bewertungen endgültig löschen? Die Anfragen bleiben als Verlauf erhalten.",
        )
      )
        return;
      await api("beers/" + d.deleteBeer, { method: "DELETE" });
      await load();
      return flash("Bier gelöscht.");
    }
    if (d.edit) {
      state.view = "new";
      renderNew(beer(d.edit));
      app.scrollIntoView();
      return;
    }
    if (d.revise) {
      const r =
        state.data.reviews.find((r) => r.id === d.revise) ||
        state.detail?.reviews.find((r) => r.id === d.revise);
      return openReview(r.requestId, r);
    }
    if (d.remove) {
      if (!confirm("Deine Bewertung endgültig löschen?")) return;
      await api("reviews/" + d.remove, { method: "DELETE" });
      if (dialog.open) dialog.close();
      await load();
      state.workbenchTab = "reviews";
      setView("mine");
      return;
    }
    if (target.dataset.page) {
      await load(state.data.page + Number(target.dataset.page));
      return setView("market");
    }
    if (target.dataset.view) return setView(target.dataset.view);
    if (target.dataset.close !== undefined) return dialog.close();
    if (target.dataset.request) return openRequest(target.dataset.request);
    if (target.dataset.detail)
      return await openDetail(
        target.dataset.detail,
        target.dataset.focusReview,
      );
    if (target.dataset.review)
      return openReview(
        target.dataset.review,
        reviewForRequest(target.dataset.review),
      );

    if (target.dataset.status) {
      if (
        target.dataset.value === "undo" &&
        !confirm(
          "Versand oder Übergabe zurücknehmen? Der Bestand wird gegebenenfalls korrigiert und der Anfrager informiert.",
        )
      )
        return;
      if (
        target.dataset.value === "cancelled" &&
        !confirm("Anfrage zurückziehen?")
      )
        return;
      const result = await api(`/api/requests/${target.dataset.status}`, {
        method: "PATCH",
        body: JSON.stringify({ status: target.dataset.value }),
      });
      const label = {
        shipped: "Bier verschickt.",
        handed_over: "Bier übergeben.",
        undo: "Bestätigung korrigiert.",
        cancelled: "Anfrage zurückgezogen.",
      }[target.dataset.value];
      await load();
      return flash(
        label +
          (result.notified
            ? " Nachricht versendet."
            : " Die E-Mail konnte nicht versendet werden."),
      );
    }

    if (target.dataset.toggle) {
      await api(`/api/beers/${target.dataset.toggle}/availability`, {
        method: "PATCH",
        body: JSON.stringify({ available: target.dataset.next === "true" }),
      });
      flash("Verfügbarkeit geändert.");
      return await load();
    }
  } catch (error) {
    if (dialog.open) {
      const p = document.createElement("p");
      p.role = "alert";
      p.textContent = error.message;
      dialog.querySelector(".dialog-inner").prepend(p);
    } else flash(error.message);
  }
});

app.addEventListener("change", (event) => {
  const tab = event.target.dataset.requestFilter;
  if (tab) {
    state.requestFilters[tab] = event.target.value;
    renderMine();
  }
});

dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

function openHashView() {
  const view = hashView();
  if (!view || !state.data) return;
  if (!state.currentUserId && ["mine", "new"].includes(view)) {
    state.next = { view };
    return loginBox(() => setView(view));
  }
  if (state.view !== view) setView(view);
  else if (view === "ideas") app.scrollIntoView({block:"start"});
}
window.addEventListener("hashchange", openHashView);
const dialogObserver = new MutationObserver(() => {
  const title = dialog.querySelector("h2, h3");
  if (title) { title.id = "dialog-title"; dialog.setAttribute("aria-labelledby","dialog-title"); }
});
dialogObserver.observe(dialog, {childList:true, subtree:false});
load()
  .then(() => {
    if (new URL(location.href).searchParams.has("auth")) resumeLogin();
    else openHashView();
  })
  .catch((error) => {
    app.innerHTML = `<div class="empty"><b>App konnte nicht geladen werden.</b><br>${esc(error.message)}</div>`;
  });
