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
