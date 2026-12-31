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

test("Hilfe und Rechtliches sind öffentlich, auch mit Unterpfad; Sprungmarken und mobile Darstellung", async t => {
  const {start} = await fixture(t, true);
  const base = await start({}, "/demo/biere/");
  const page = await browserPage(t);
  await page.goto(base);
  await page.getByRole("navigation", {name: "Hauptnavigation"}).getByRole("link", {name: "Was erwartet mich?"}).click();
  assert.equal(await page.locator("h1").innerText(), "Was erwartet mich?");
  const anchors = await page.locator(".info-toc a").evaluateAll(links => links.map(a => a.getAttribute("href")));
  assert.ok(anchors.length >= 10);
  for (const hash of anchors) assert.equal(await page.locator(hash).count(), 1);
  await page.locator('.info-toc a[href="#bewertungen-einsehen"]').click();
  assert.equal(new URL(page.url()).hash, "#bewertungen-einsehen");
  assert.match(await page.locator("#bewertungen-einsehen").innerText(), /ausschließlich deine eigene Bewertung/);
  for (const name of ["Impressum", "Nutzungsregeln & Disclaimer", "Datenschutz"]) {
    await page.getByRole("navigation", {name: "Informationen und Rechtliches"}).getByRole("link", {name, exact: true}).click();
    assert.equal(await page.locator("h1").innerText(), name);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await page.getByRole("navigation", {name: "Hauptnavigation"}).getByRole("link", {name:"Zum Bierregal"}).click();
  assert.equal(page.url(), base);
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
