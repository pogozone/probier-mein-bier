const adminTabs = {
  beers: "Liste der Biere",
  users: "Liste der User",
  requests: "Liste der Anfragen",
  reviews: "Liste der Bewertungen",
  statistics: "Statistik",
  moderation: "Moderation",
  reports: "Meldungen",
  system: "Systemstatus",
  audit: "Audit-Log",
};
const adminLabels = {
  name: "Name",
  style: "Bierstil",
  createdAt: "Datum",
  owner: "Brauer",
  bottles: "Flaschen",
  available: "Verfügbar",
  visibility: "Sichtbarkeit",
  reviewCount: "Bewertungen",
  email: "E-Mail",
  lastActivityAt: "Letzte Aktion",
  beerCount: "Biere",
  requestCount: "Anfragen",
  status: "Status",
  beer: "Bier",
  requester: "Anfrager",
  category: "Status",
  handover: "Übergabeart",
  fulfilledAt: "Übergabedatum",
  completedAt: "Bewertet am",
  durationDays: "Dauer (Tage)",
  reviewer: "Bewerter",
  total: "Punkte (max. 50)",
  appearance: "Aussehen",
  aroma: "Aroma",
  flavor: "Geschmack",
  mouthfeel: "Mundgefühl",
  overall: "Gesamteindruck",
  actor: "Administrator",
  action: "Aktion",
  targetId: "Ziel-ID",
  reason: "Begründung",
  outcome: "Ergebnis",
};
const adminColumns = {
  beers: [
    "name",
    "style",
    "createdAt",
    "owner",
    "bottles",
    "available",
    "visibility",
    "reviewCount",
  ],
  users: [
    "name",
    "email",
    "createdAt",
    "lastActivityAt",
    "beerCount",
    "requestCount",
    "reviewCount",
    "status",
  ],
  requests: [
    "beer",
    "owner",
    "requester",
    "category",
    "handover",
    "createdAt",
    "fulfilledAt",
    "completedAt",
    "durationDays",
  ],
  reviews: [
    "beer",
    "reviewer",
    "createdAt",
    "total",
    "appearance",
    "aroma",
    "flavor",
    "mouthfeel",
    "overall",
  ],
  audit: ["createdAt", "actor", "action", "targetId", "reason", "outcome"],
};
const adminStatuses = {
  visible: "Sichtbar",
  hidden: "Verborgen",
  moderated: "Administrativ verborgen",
  deleting: "Wird gelöscht",
  active: "Aktiv",
  suspended: "Gesperrt",
  new: "Neu",
  open: "Offen",
  reviewed: "Bewertet",
  declined: "Abgelehnt",
  cancelled: "Zurückgezogen",
  archived: "Archiviert",
  shipping: "Versand",
  pickup: "Abholung",
  success: "Erfolgreich",
  failed: "Fehlgeschlagen",
  pending: "Ausstehend",
  beer_hide: "Bier verbergen",
  beer_restore: "Bier freigeben",
  review_remove: "Bewertung entfernen",
  user_suspend: "Konto sperren",
  user_restore: "Konto entsperren",
};
const adminFilters = {
  beers: ["visible", "hidden", "moderated", "deleting"],
  users: ["active", "suspended"],
  requests: ["new", "open", "reviewed", "declined", "cancelled", "archived"],
  audit: ["success", "failed", "pending"],
};
const adminState = {
  tab: "beers",
  moderation: "beers",
  page: 1,
  search: "",
  filter: "",
  sort: "createdAt",
  direction: "desc",
  revision: 0,
};
function adminCell(key, value) {
  if (value == null || value === "") return "Nicht erfasst";
  if (typeof value === "boolean") return value ? "Ja" : "Nein";
  if (key.endsWith("At") || key === "at") {
    const d = new Date(value);
    return Number.isNaN(d.getTime())
      ? "Nicht erfasst"
      : d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
  }
  return esc(
    [
      "status",
      "visibility",
      "category",
      "handover",
      "outcome",
      "action",
    ].includes(key)
      ? adminStatuses[value] || value
      : value,
  );
}
function adminHeading(type, key) {
  if (key === "createdAt")
    return (
      {
        users: "Registrierung",
        beers: "Eingestellt am",
        requests: "Angefragt am",
        reviews: "Bewertet am",
      }[type] || "Zeitpunkt"
    );
  return adminLabels[key] || key;
}
function adminTable(headers, rows) {
  return (
    '<div class="admin-table-wrap"><table class="admin-table"><thead><tr>' +
    headers.map((h) => '<th scope="col">' + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) => "<tr>" + r.map((v) => "<td>" + v + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
function adminAction(type, row) {
  let label, value;
  if (type === "beers") {
    if (row.visibility === "deleting") return "–";
    value = row.visibility !== "moderated";
    label = value ? "Verbergen" : "Freigeben";
  } else if (type === "users") {
    if (row.id === state.currentUserId) return "Eigenes Konto";
    value = row.status !== "suspended";
    label = value ? "Sperren" : "Entsperren";
  } else {
    value = true;
    label = "Entfernen";
  }
  return (
    '<button class="btn secondary" data-admin-action="' +
    type +
    '" data-id="' +
    esc(row.id) +
    '" data-value="' +
    value +
    '">' +
    label +
    "</button>"
  );
}
function adminModerationDialog(type, id, value, label) {
  dialog.innerHTML =
    '<div class="dialog-inner"><h2>' +
    esc(label) +
    '</h2><p>Diese Aktion wird mit deiner Begründung protokolliert. Keine privaten Adressen oder Kontaktnachrichten eintragen.</p><form id="adminModerationForm"><label>Begründung<textarea required maxlength="500" name="reason"></textarea></label><div class="actions"><button class="btn acid">' +
    esc(label) +
    '</button><button type="button" class="btn secondary" data-close>Abbrechen</button></div></form></div>';
  dialog.showModal();
  onSubmit(document.querySelector("#adminModerationForm"), async (event) => {
    const reason = new FormData(event.currentTarget).get("reason");
    const body = { reason };
    if (type === "beers") body.hidden = value;
    if (type === "users") body.suspended = value;
    await api("admin/" + type + "/" + encodeURIComponent(id), {
      method: type === "reviews" ? "DELETE" : "PATCH",
      body: JSON.stringify(body),
    });
    dialog.close();
    flash("Moderation gespeichert.");
    await load();
  });
}
function adminReportsList(rows) {
  return rows.length ? adminTable(["Zeitpunkt", "Ziel", "Grund", "Aktion"], rows.map(r => [
    esc(r.createdAt), esc(r.targetType + " / " + r.targetId), esc(r.reason || "Gelöscht"),
    '<button class="btn secondary" data-admin-action="reports" data-id="' + esc(r.id) + '">Meldung abschließen</button>'
  ])) : '<p>Keine offenen Meldungen.</p>';
}
function adminList(type, result) {
  const keys = adminColumns[type];
  const moderation = adminState.tab === "moderation";
  const options = (values, selected, labels) =>
    values
      .map(
        (v) =>
          '<option value="' +
          esc(v) +
          '"' +
          (v === selected ? " selected" : "") +
          ">" +
          esc(labels(v)) +
          "</option>",
      )
      .join("");
  return (
    '<form class="admin-filters" id="adminFilters"><label>Suche<input name="search" maxlength="100" value="' +
    esc(adminState.search) +
    '" placeholder="Suchen"></label>' +
    (adminFilters[type]
      ? '<label>Filter<select name="filter">' +
        options(
          ["", ...adminFilters[type]],
          adminState.filter,
          (v) => adminStatuses[v] || "Alle",
        ) +
        "</select></label>"
      : "") +
    '<label>Sortieren nach<select name="sort">' +
    options(keys, adminState.sort, (k) => adminHeading(type, k)) +
    "</select></label>" +
    '<label>Reihenfolge<select name="direction">' +
    options(["desc", "asc"], adminState.direction, (v) =>
      v === "asc" ? "Aufsteigend" : "Absteigend",
    ) +
    '</select></label><button class="btn secondary">Anwenden</button></form>' +
    (result.rows.length
      ? adminTable(
          [
            ...keys.map((k) => adminHeading(type, k)),
            ...(moderation ? ["Aktion"] : []),
          ],
          result.rows.map((row) => [
            ...keys.map((k) => adminCell(k, row[k])),
            ...(moderation ? [adminAction(type, row)] : []),
          ]),
        )
      : '<p class="empty">Keine Einträge gefunden.</p>') +
    '<div class="actions admin-pagination"><button class="btn secondary" data-admin-page="' +
    (result.page - 1) +
    '" ' +
    (result.page === 1 ? "disabled" : "") +
    ">Zurück</button><span>Seite " +
    result.page +
    " · " +
    result.total +
    ' Einträge</span><button class="btn secondary" data-admin-page="' +
    (result.page + 1) +
    '" ' +
    (result.page * result.pageSize >= result.total ? "disabled" : "") +
    ">Weiter</button></div>"
  );
}
function adminStats(data) {
  const labels = [
    ["userCount", "Registrierte User"],
    ["activeUsers", "Aktive User (30 Tage)"],
    ["beerCount", "Biere"],
    ["requestCount", "Anfragen"],
    ["reviewCount", "Bewertungen"],
  ];
  const section = (title, rows, heading) =>
    '<section class="panel"><h3>' +
    title +
    "</h3>" +
    (rows.length
      ? adminTable(
          [heading, "Anzahl"],
          rows.map((r) => [esc(r._id), esc(r.count)]),
        )
      : "<p>Keine Daten erfasst.</p>") +
    "</section>";
  return (
    '<div class="admin-metrics">' +
    labels
      .map(
        ([k, l]) =>
          '<div class="panel"><strong>' +
          esc(data[k]) +
          "</strong><div>" +
          l +
          "</div></div>",
      )
      .join("") +
    "</div>" +
    section(
      "Registrierungen der letzten 12 Monate",
      data.registrations,
      "Monat",
    ) +
    section("Bewertungen der letzten 12 Monate", data.reviewActivity, "Monat") +
    section("Häufigste Bierstile", data.styles, "Bierstil")
  );
}
function adminSystem(data) {
  const mb = (n) =>
    Number.isFinite(n)
      ? new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(
          n / 1048576,
        ) + " MiB"
      : "Nicht erfasst";
  return (
    '<div class="panel"><h3>Systemstatus</h3><dl><dt>Datenbank</dt><dd>' +
    (data.database === "ok" ? "Erreichbar" : "Fehler") +
    "</dd><dt>Bildspeicher</dt><dd>" +
    (data.storage.status === "ok" ? "Lesbar und beschreibbar" : "Fehler") +
    "</dd><dt>Bilder</dt><dd>" +
    esc(data.storage.files ?? "Nicht erfasst") +
    "</dd><dt>Belegt / frei</dt><dd>" +
    mb(data.storage.bytes) +
    " / " +
    mb(data.storage.freeBytes) +
    "</dd><dt>SMTP-Relay</dt><dd>" +
    (data.mailConfigured
      ? "Konfiguriert (kein Versandtest)"
      : "Nicht konfiguriert") +
    "</dd><dt>Mailfehler (30 Tage)</dt><dd>" +
    esc(data.failureCount) +
    '</dd></dl></div><div class="panel"><h3>Letzte Mailfehler (max. 20)</h3>' +
    (data.failures.length
      ? adminTable(
          ["Zeitpunkt", "Ereignis", "Fehlercode"],
          data.failures.map((r) => [
            adminCell("at", r.at),
            esc(r.event),
            esc(r.code),
          ]),
        )
      : "<p>Keine protokollierten Fehler.</p>") +
    "</div>"
  );
}
function adminReset() {
  Object.assign(adminState, {
    page: 1,
    search: "",
    filter: "",
    sort: "createdAt",
    direction: "desc",
  });
}
async function mountAdmin() {
  const area = document.querySelector("#admin-area");
  if (!area || !state.data.admin) return;
  const revision = ++adminState.revision;
  const tab = adminState.tab;
  const type = tab === "moderation" ? adminState.moderation : tab;
  const nav = Object.entries(adminTabs)
    .map(
      ([k, l]) =>
        '<button class="btn secondary" data-admin-tab="' +
        k +
        '" aria-pressed="' +
        (k === tab) +
        '">' +
        l +
        "</button>",
    )
    .join("");
  const sub =
    tab === "moderation"
      ? '<p>Moderationsaktionen sind endgültig oder bis zur Freigabe wirksam und werden protokolliert. Eine Kontosperre verbirgt Biere nicht automatisch.</p><nav class="workbench-tabs" aria-label="Moderationsobjekt">' +
        [
          ["beers", "Biere"],
          ["users", "User"],
          ["reviews", "Bewertungen"],
        ]
          .map(
            ([k, l]) =>
              '<button class="btn secondary" data-admin-moderation="' +
              k +
              '" aria-pressed="' +
              (k === type) +
              '">' +
              l +
              "</button>",
          )
          .join("") +
        "</nav>"
      : "";
  area.innerHTML =
    '<h3>Administration</h3><nav class="workbench-tabs" aria-label="Administration">' +
    nav +
    "</nav>" +
    sub +
    '<div id="admin-result" aria-live="polite">Wird geladen …</div>';
  area.onclick = (event) => {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.dataset.adminTab) {
      adminState.tab = b.dataset.adminTab;
      adminReset();
      mountAdmin();
    } else if (b.dataset.adminModeration) {
      adminState.moderation = b.dataset.adminModeration;
      adminReset();
      mountAdmin();
    } else if (b.dataset.adminPage && !b.disabled) {
      adminState.page = Number(b.dataset.adminPage);
      mountAdmin();
    } else if (b.dataset.adminAction)
      adminModerationDialog(
        b.dataset.adminAction,
        b.dataset.id,
        b.dataset.value === "true",
        b.textContent,
      );
  };
  try {
    const query = new URLSearchParams({
      page: String(adminState.page),
      search: adminState.search,
      filter: adminState.filter,
      sort: adminState.sort,
      direction: adminState.direction,
    });
    const result = await api("admin/" + type + "?" + query);
    if (!area.isConnected || revision !== adminState.revision) return;
    area.querySelector("#admin-result").innerHTML =
      tab === "statistics"
        ? adminStats(result)
        : tab === "system"
          ? adminSystem(result)
          : tab === "reports"
            ? adminReportsList(result.rows)
            : adminList(type, result);
    const form = area.querySelector("#adminFilters");
    if (form)
      form.onsubmit = (event) => {
        event.preventDefault();
        const f = new FormData(form);
        Object.assign(adminState, {
          page: 1,
          search: f.get("search"),
          filter: f.get("filter") || "",
          sort: f.get("sort"),
          direction: f.get("direction"),
        });
        mountAdmin();
      };
  } catch (error) {
    if (area.isConnected && revision === adminState.revision)
      area.querySelector("#admin-result").textContent = error.message;
  }
}
