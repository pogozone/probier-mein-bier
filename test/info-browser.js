const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { fixture } = require("./harness");
const { services } = require("./services");

async function browserPage(t) {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 390, height: 844}});
  page.setDefaultTimeout(7500);
  return page;
}

test("Security-Header auf öffentlichen Seiten und no-store auf Fehlerantworten", async t => {
  const {start} = await fixture(t, true);
  const base = await start({}, "/demo/biere/");
  for (const path of ["", "hilfe.html", "impressum.html", "datenschutz.html", "disclaimer.html", "styles.css"]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    const csp = response.headers.get("content-security-policy");
    assert.match(csp, /style-src 'self'(?:;|$)/);
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.equal(response.headers.get("cross-origin-embedder-policy"), "require-corp");
    assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.equal(response.headers.get("cross-origin-opener-policy"), "same-origin");
  }
  const missing = await fetch(base + "robots.txt");
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("cache-control"), "no-store");
  const unavailable = await fetch(base + "api/bootstrap");
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("cache-control"), "no-store");
});

test("Hilfe und Rechtliches sind öffentlich, auch mit Unterpfad; Sprungmarken und mobile Darstellung", async t => {
  const {start} = await fixture(t, true);
  const base = await start({}, "/demo/biere/");
  const page = await browserPage(t);
  const cspErrors = [];
  page.on("console", message => {
    if (message.type() === "error" && /(content security policy|cross-origin-embedder-policy|blocked by response)/i.test(message.text())) cspErrors.push(message.text());
  });
  const response = await page.goto(base);
  assert.equal(response.status(), 200);
  assert.ok(await page.evaluate(() => !!document.querySelector("link[rel=stylesheet]").sheet));

  await page.getByRole("navigation", {name: "Hauptnavigation"}).getByRole("link", {name: "Was erwartet mich?"}).click();
  assert.equal(await page.locator("h1").innerText(), "Was erwartet mich?");
  const anchors = await page.locator(".info-toc a").evaluateAll(links => links.map(a => a.getAttribute("href")));
  assert.ok(anchors.includes("#ideenliste"));
  assert.ok(anchors.length >= 11);
  for (const hash of anchors) assert.equal(await page.locator(hash).count(), 1);
  await page.locator('.info-toc a[href="#bewertungen-einsehen"]').click();
  assert.equal(new URL(page.url()).hash, "#bewertungen-einsehen");
  assert.match(await page.locator("#bewertungen-einsehen").innerText(), /ausschließlich deine eigene Bewertung/);
  for (const name of ["Impressum", "Nutzungsregeln & Disclaimer", "Datenschutz"]) {
    await page.getByRole("navigation", {name: "Informationen und Rechtliches"}).getByRole("link", {name, exact: true}).click();
    assert.equal(await page.locator("h1").innerText(), name);
    assert.equal(await page.locator(".footer-links a").count(), 3);
    assert.equal(await page.locator(".footer-links a", {hasText:"Was erwartet mich?"}).count(), 0);
    assert.deepEqual(await page.getByRole("navigation", {name:"Hauptnavigation"}).getByRole("link").allTextContents(),
      ["Was erwartet mich?", "Biere entdecken", "Meine Werkbank", "Ideen- und Wunschliste", "Bier einstellen"]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await page.getByRole("navigation", {name: "Hauptnavigation"}).getByRole("link", {name:"Biere entdecken"}).click();
  assert.equal(new URL(page.url()).href, base + "#market");
  assert.deepEqual(cspErrors, []);
});

test("Direkte E-Mail-Kontoerstellung: erst PIN, dann SeaSpider-Konvertierung; bestehendes Konto erkannt", async t => {
  const s = await services(t, "probier-mein-bier");
  const {start, db} = await fixture(t);
  const base = (await start({...s.env, NODE_ENV:"production"}, "/demo/biere/"));
  const page = await browserPage(t);
  await page.goto(base);
  await page.locator("[data-login]").click();
  assert.ok(await page.locator("[data-google-register]").isVisible());
  await page.locator("[data-email-register]").click();
  assert.equal(await page.locator("dialog h2").innerText(), "SeaSpider-Konto per E-Mail erstellen");
  assert.equal(await page.locator("#conversionForm").count(), 0);
  await page.locator("#login [name=email]").fill(s.person.email);
  await page.locator("#login button[type=submit]").click();
  await page.locator("#login [name=pin]").fill("000000" === s.codes.get(s.person.email) ? "111111" : "000000");
  await page.locator("#login button[type=submit]").click();
  await page.locator("#login [role=alert]").waitFor();
  assert.equal(await page.locator("#conversionForm").count(), 0);
  assert.equal(await db.collection("users").countDocuments({email:s.person.email}),0);
  await page.locator("#login [name=pin]").fill(s.codes.get(s.person.email));
  await page.locator("#login button[type=submit]").click();
  await page.locator("#conversionForm").waitFor();
  assert.equal(await page.locator("dialog h2").innerText(), "SeaSpider-Konto erstellen");
  const before = await db.collection("users").findOne({email:s.person.email});
  assert.ok(before);
  assert.ok(!before.identity);
  await page.locator("#conversionForm [name=username]").fill("testbrauer");
  await page.locator("#conversionForm [name=password]").fill("eine lange sichere Testpassphrase");
  await page.locator("#conversionForm [name=confirmation]").fill("eine lange sichere Testpassphrase");
  await page.locator("#conversionForm button[type=submit]").click();
  await page.locator("[data-dashboard]").waitFor();
  const after = await db.collection("users").findOne({email:s.person.email});
  assert.equal(after.id, before.id);
  assert.ok(after.identity);
  await page.locator("[data-logout]").click();
  await page.locator("[data-login]").click();
  await page.locator("[data-email-register]").click();
  await page.locator("#login [name=email]").fill(s.person.email);
  await page.locator("#login button[type=submit]").click();
  await page.locator("#login [name=pin]").waitFor();
  await page.locator("#login [name=pin]").fill(s.codes.get(s.person.email));
  await page.locator("#login button[type=submit]").click();
  await page.getByRole("heading",{name:"Du hast bereits ein Konto"}).waitFor();
  assert.equal(await page.locator("#conversionForm").count(),0);
  assert.equal(await db.collection("users").countDocuments({email:s.person.email}),1);
});

test("Ideenliste im Browser: Gast, Erstellung, Bearbeitung, Admin und durchgängige Navigation", async t => {
  const s=await services(t);
  const {start}=await fixture(t);
  const base=await start(s.env,"/demo/biere/");
  const page=await browserPage(t);
  const nav=page.getByRole("navigation",{name:"Hauptnavigation"});
  const names=["Was erwartet mich?", "Biere entdecken", "Meine Werkbank", "Ideen- und Wunschliste", "Bier einstellen"];
  const ideasLink=nav.getByRole("link",{name:"Ideen- und Wunschliste"});
  await page.goto(base);
  await page.locator("[data-login]").waitFor();
  await ideasLink.click();
  await page.locator("[data-idea-login]").click();
  assert.equal(await page.locator("#ideaForm").count(),0);
  await page.locator("#login [name=email]").fill("owner@example.org");
  await page.locator("#login button[type=submit]").click();
  await page.locator("#login [name=pin]").waitFor();
  await page.locator("#login [name=pin]").fill(s.codes.get("owner@example.org"));
  await page.locator("#login button[type=submit]").click();
  await page.locator("#ideaForm").waitFor();
  await page.locator("#ideaForm [name=category]").selectOption("wish");
  await page.locator("#ideaForm [name=title]").fill("Mein Wunsch");
  const payload="<img src=x onerror=alert(1)>\nZeile zwei";
  await page.locator("#ideaForm [name=text]").fill(payload);
  await page.locator("#ideaForm button[type=submit]").click();
  const card=page.locator(".idea-card").filter({hasText:"Mein Wunsch"});
  await card.waitFor();
  assert.equal(await card.locator(".idea-text").innerText(),payload);
  assert.equal(await card.locator("img").count(),0);
  await card.getByRole("button",{name:"Bearbeiten"}).click();
  assert.equal(await page.locator("#editIdeaForm [name=title]").inputValue(),"Mein Wunsch");
  await page.locator("#editIdeaForm [name=title]").fill("Verbesserter Wunsch");
  await page.locator("#editIdeaForm button[type=submit]").click();
  await page.getByRole("heading",{name:"Verbesserter Wunsch"}).waitFor();
  assert.deepEqual(await nav.getByRole("link").allTextContents(),names);
  assert.equal(await ideasLink.getAttribute("aria-current"),"page");
  await nav.getByRole("link",{name:"Was erwartet mich?"}).click();
  assert.deepEqual(await nav.getByRole("link").allTextContents(),names);
  await page.locator("#ideenliste a.btn").click();
  await page.getByRole("heading",{name:"Verbesserter Wunsch"}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
  await page.locator("[data-logout]").click();
  await page.locator("[data-account], [data-login]").first().waitFor();
  await page.locator("[data-idea-login]").waitFor();
  await page.locator("[data-idea-login]").click();
  Object.assign(s.person,{email:"admin@example.org",sub:"admin-id",role:"admin"});
  await page.locator("dialog [data-sea]").click();
  await page.getByRole("heading",{name:"Alle Einträge"}).waitFor();
  const adminCard=page.locator(".idea-card").filter({hasText:"Verbesserter Wunsch"});
  assert.match(await adminCard.innerText(),/owner@example.org/);
  assert.equal(await adminCard.locator("[data-edit-idea]").count(),0);
  assert.equal(await adminCard.locator("[data-delete-idea]").count(),0);
});

test("Live-Suche, Verfügbarkeitsschalter, Login-Links und Druckberechtigung", async t => {
  // Synthetic API responses isolate the frontend from MongoDB and allow inverted response timing.
  const {start} = await fixture(t, true);
  const base = await start({}, "/demo/biere/");
  const page = await browserPage(t);
  const seed = require("../data/seed.json");
  const people = seed.users;
  const beers = seed.beers.map(beer => ({...beer, owner: people.find(p => p.id === beer.ownerId), reviewCount: 0, averageScore: null, ratingsHidden:true}));
  let actor = "", visibleReviews = false;
  const calls = [];
  await page.route("**/api/bootstrap?*", async route => {
    const query = new URL(route.request().url()).searchParams;
    const search = query.get("search") || "", available = query.get("available") === "1";
    calls.push({search, available, page:query.get("page")});
    // A previous response may arrive after a later query.
    if (search === "Hopfen") await new Promise(resolve => setTimeout(resolve, 750));
    const matching = beers.filter(b => (!available || b.available && b.bottles > 0) && (!search || [b.name,b.style,b.location.city].join(" ").toLowerCase().includes(search.toLowerCase())));
    await route.fulfill({json:{currentUserId:actor, sea:false, admin:false, seaEnabled:true, mailEnabled:true, users:people, beers, requests:[], reviews:[], page:1, hasNext:false, workPage:1, workHasNext:false, marketIds:matching.map(b=>b.id)}}).catch(() => undefined);
  });
  await page.route("**/api/beers/*", route => {
    const id = new URL(route.request().url()).pathname.split("/").pop();
    const item = beers.find(b => b.id === id);
    const reviews = visibleReviews ? [{id:"r1", reviewerId:"u1", reviewer:people[0], appearance:4, aroma:8, flavor:17, mouthfeel:4, overall:9,total:42,createdAt:"2026-12-01T12:00:00Z",notes:{}}] : [];
    return route.fulfill({json:{beer:item, reviews, history:[], sensory:null, reviewsHidden:true}});
  });
  const cards = page.locator("#marketResults .card");
  const search = page.locator("#marketSearch [name=search]");
  const toggle = page.getByRole("switch", {name:"Nur verfügbare Biere"});
  const count = async n => page.waitForFunction(n => document.querySelectorAll("#marketResults .card").length === n,n);
  await page.goto(base);
  await count(3);
  assert.equal(await page.locator("#marketSearch button[type=submit]").count(),0);
  assert.equal(await page.locator(".footer-links a").count(),3);
  const switchBox = await toggle.boundingBox();
  const textBox = await page.locator(".market-availability span").boundingBox();
  assert.ok(Math.abs((switchBox.y+switchBox.height/2)-(textBox.y+textBox.height/2)) < 3);
  await toggle.focus();
  await page.keyboard.press("Space");
  await count(2);
  assert.equal(calls.at(-1).available,true);
  await toggle.uncheck();
  await count(3);
  const slow = page.waitForRequest(req => new URL(req.url()).searchParams.get("search") === "Hopfen");
  await search.fill("Hopfen");
  await slow;
  await search.fill("Isar");
  await count(1);
  assert.match(await cards.first().innerText(),/Isar Lager/);
  assert.equal(await search.inputValue(),"Isar");
  assert.ok(await search.evaluate(el=>el === document.activeElement));
  await page.waitForTimeout(850);
  assert.match(await cards.first().innerText(),/Isar Lager/);
  const combined = page.waitForRequest(req => { const url=new URL(req.url()); return url.searchParams.get("available")==="1" && url.searchParams.get("search")==="Isar"; });
  await toggle.check();
  await combined;
  await page.locator("[data-reset-search]").click();
  await count(3);
  assert.equal(await search.inputValue(),"");
  assert.equal(await toggle.isChecked(),false);
  assert.equal(calls.at(-1).page,"1");

  await page.locator("[data-login]").click();
  const styles = el => {const css=getComputedStyle(el);return [css.color,css.borderStyle,css.borderRadius,css.textDecorationLine,css.padding,css.fontSize];};
  assert.deepEqual(await page.locator(".login-links a").first().evaluate(styles),await page.locator(".footer-links a").first().evaluate(styles));
  await page.locator("[data-email-register]").click();
  assert.equal(await page.locator(".login-links a").count(),2);
  await page.locator("[data-close]").click();

  // Deliberately return a synthetic visible review even as guest: print still requires login.
  visibleReviews=true;
  await cards.first().locator("[data-detail]").click();
  await page.locator("dialog[open]").waitFor();
  assert.equal(await page.locator("[data-print-report]").count(),0);
  await page.locator("[data-close]").click();
  actor="u1"; visibleReviews=false;
  await page.reload();
  await page.locator("[data-logout]").waitFor();
  await cards.first().locator("[data-detail]").click();
  await page.locator("dialog[open]").waitFor();
  assert.equal(await page.locator("[data-print-report]").count(),0);
  await page.locator("[data-close]").click();
  visibleReviews=true;
  await cards.first().locator("[data-detail]").click();
  await page.locator("[data-print-report]").waitFor();
  await page.evaluate(() => {window.print=()=>{window.__printed=true;};});
  await page.locator("[data-print-report]").click();
  assert.equal(await page.evaluate(()=>window.__printed),true);
});
