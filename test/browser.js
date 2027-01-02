const test = require("node:test"),
  assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { fixture } = require("./harness");
test("Zwei Brauer stellen ein Bier ein, fragen es an, bestätigen und bewerten", async (t) => {
  const { start, db } = await fixture(t);
  const s = await require("./services").services(t);
  const a = await start({ ...s.env, NODE_ENV: "production" }),
    b = await start({ ...s.env, NODE_ENV: "production" }, "/demo/biere/");
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1160 },
  });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const click = (s) => page.locator(s).first().click();
  const fill = (key, val) => page.fill('[name="' + key + '"]', val);
  async function login(email) {
    await fill("email", email);
    await click("#login button");
    await page.waitForSelector("[name=pin]");
    await fill("pin", s.codes.get(email));
    await click("#login button");
    await page.waitForSelector("[data-logout]");
  }
  await page.goto(a);
  await page.waitForFunction(() => {
    const image = document.querySelector('.hero-art-image img');
    return image?.complete && image.naturalWidth > 0;
  });
  await page.waitForSelector(".card");
  assert.equal(await page.locator("#marketSearch button[type=submit]").count(), 0);
  await page.fill("#marketSearch [name=search]", "Isar");
  await page.waitForFunction(() => document.querySelectorAll("#marketResults .card").length === 1 && document.querySelector("#marketResults").textContent.includes("Isar Lager"));
  await click("[data-reset-search]");
  await page.locator('article:has-text("Kellerkind")').waitFor();
  await page.getByRole("switch", {name: "Nur verfügbare Biere"}).check();
  await page.locator('article:has-text("Kellerkind")').waitFor({state:"hidden"});
  await page.getByRole("switch", {name: "Nur verfügbare Biere"}).uncheck();
  await page.locator('article:has-text("Kellerkind")').waitFor();
  if (process.env.PORTFOLIO)
    await page.screenshot({ path: "docs/bierregal.png" });
  await click(".nav-link[data-view=new]");
  await login("owner@example.org");
  await fill("postalCode", "80803");
  await fill("city", "München");
  await fill("name", "Melonaut Test");
  await fill("style", "Pils");
  await fill("styleTarget", "Melone, Honig");
  await page.check("[name=shippingAvailable]");
  await fill("shippingCost", "0");
  const buffer = await require("sharp")({
    create: { width: 10, height: 10, channels: 3, background: "orange" },
  })
    .png()
    .toBuffer();
  await page
    .locator("[name=imageFile1]")
    .setInputFiles({ name: "bier.png", mimeType: "image/png", buffer });
  await page
    .locator("[name=imageFile2]")
    .setInputFiles({ name: "bier2.png", mimeType: "image/png", buffer });
  await page.locator("#beerForm").evaluate((f) => f.requestSubmit());
  await page.waitForSelector('article:has-text("Melonaut Test") img');
  await click('article:has-text("Melonaut Test") [data-detail]');
  await page.getByRole("heading", {name:"Noch keine Bewertungen"}).waitFor();
  assert.equal(await page.locator("[data-print-report]").count(), 0);
  await click("[data-close]");
  await click("[data-workbench=profile]");
  assert.equal(
    await page.locator("#app input[type=email]").inputValue(),
    "owner@example.org",
  );
  assert.equal(await page.locator("#profileForm").count(), 0);
  assert.equal(await page.locator("[data-personal-export]").count(), 1);
  await click("[data-workbench=beers]");
  await page.goto(b);
  const sample = await db
    .collection("beers")
    .findOne({ name: "Melonaut Test" });
  await db.collection("reviews").insertOne({
    beerId: sample.id,
    id: "sample",
    requestId: "sample",
    reviewerId: "u3",
    appearance: 3,
    aroma: 6,
    flavor: 15,
    mouthfeel: 4,
    overall: 8,
    total: 36,
    notes: { descriptors: "Melone, Birne" },
    createdAt: new Date().toISOString(),
  });
  await click('article:has-text("Melonaut Test") [data-detail]');
  await page.waitForSelector("dialog .empty");
  assert.match(await page.innerText("dialog .empty"), /Melde dich an/);
  assert.equal(await page.locator(".sensory").count(), 0);
  assert.equal(await page.locator("[data-print-report]").count(), 0);
  await click("[data-close]");
  await click('article:has-text("Melonaut Test") [data-request]');
  await login("a@example.org");
  await page.selectOption("#requestForm [name=handover]", "shipping");
  assert.equal(await page.locator("[name=shippingStreet]").isVisible(), true);
  assert.equal(
    await page.locator("[name=shippingStreet]").evaluate((e) => e.required),
    true,
  );
  assert.equal(
    await page.locator("#requestForm").evaluate((f) => f.checkValidity()),
    false,
  );
  await page.selectOption("#requestForm [name=handover]", "pickup");
  assert.equal(await page.locator("[name=shippingStreet]").isVisible(), false);
  await fill("pickupNote", "Samstag wäre gut");
  await click("#requestForm .acid");
  await page.waitForSelector("#requestForm", { state: "hidden" });
  await page.goto(a);
  await page.waitForSelector(".card");
  await click("[data-view=mine]");
  await click("[data-workbench=incoming]");
  assert.match(await page.innerText(".request-progress"), /Neu/i);
  await click(".request-contact summary");
  assert.match(await page.innerText(".request-contact"), /Samstag wäre gut/);
  await click("[data-pickup-reply]");
  await fill("message", "Samstag um 18 Uhr");
  await click("#pickupReplyForm .acid");
  await page.waitForSelector("#pickupReplyForm", { state: "hidden" });
  await click("[data-value=handed_over]");
  await page.waitForSelector("[data-value=handed_over]", { state: "hidden" });
  assert.match(
    await page.innerText(".request-progress"),
    /Das Bier wurde am \d+\.\d+\.\d+ übergeben/,
  );
  assert.equal(await page.locator("[data-decline-request]").count(), 0);
  assert.match(await page.innerText(".request-progress"), /Offen/i);
  await page.goto(b);
  await page.waitForSelector(".card");
  await click("[data-view=mine]");
  await click("[data-workbench=requests]");
  await click("[data-review]");
  for (const [k, n] of Object.entries({
    appearance: 5,
    aroma: 8,
    flavor: 17,
    mouthfeel: 4,
    overall: 9,
    descriptors: "Melone, Zitrus",
  }))
    await fill(k, String(n));
  await click("#reviewForm .acid");
  await page.waitForSelector(".sensory");
  assert.match(await page.innerText(".sensory"), /melone/);
  assert.equal(await page.locator("[data-print-report]").count(), 1);
  assert.equal(await page.locator(".review").count(), 1);
  assert.match(await page.innerText("dialog"), /nur deine eigene Bewertung/);
  await click("[data-revise]");
  await fill("flavor", "18");
  await click("#reviewForm .acid");
  await page.waitForSelector('.review-score:has-text("44/50")');
  await click("[data-close]");
  await page.goto(a);
  await page.waitForSelector(".card");
  await click("[data-view=mine]");
  await click("[data-workbench=incoming]");
  await page.selectOption("[data-request-filter=incoming]", "reviewed");
  assert.match(await page.innerText(".request-progress"), /Bewertet/i);
  await click("[data-focus-review]");
  await page.waitForSelector("dialog .review:focus");
  assert.match(await page.innerText("dialog .review:focus"), /44\/50/);
  await click("[data-close]");
  await page.goto(b);
  await page.waitForSelector(".card");
  await click("[data-view=mine]");
  await click("[data-workbench=profile]");
  if (await page.locator("[data-convert-account]").count()) {
    assert.equal(await page.locator("#account [data-sea]").count(), 0);
    assert.equal(await page.locator("#profileForm").count(), 0);
  assert.equal(await page.locator("[data-personal-export]").count(), 1);
    await click("[data-convert-account]");
    assert.doesNotMatch(await page.innerText("#conversionForm"), /SeaSpider/);
    assert.equal(
      await page.locator("dialog [data-google-register]").isVisible(),
      true,
    );
    await page.fill("#conversionForm [name=username]", "testuser");
    await page.fill(
      "#conversionForm [name=password]",
      "Eine lange Passphrase für den Test",
    );
    await page.fill(
      "#conversionForm [name=confirmation]",
      "Eine andere Passphrase für den Test",
    );
    await click("#conversionForm button[type=submit]");
    await page.waitForSelector("#conversionForm [role=alert]");
  }
  await click("[data-existing-account]");
  await page.waitForSelector("[data-dashboard]");
  await click("[data-view=mine]");
  await click("[data-workbench=profile]");
  await page.fill("#profileForm [name=name]", "Anzeigename Browser");
  await page.fill("#profileForm [name=street]", "Testweg");
  await click("#profileForm button[type=submit]");
  await page.waitForFunction(() =>
    document.querySelector("#flash")?.textContent.includes("gespeichert"),
  );
  await click("[data-dashboard]");
  await click("[data-detail]");
  await page.waitForSelector(".sensory");
  assert.equal(await page.locator(".review").count(), 2);
  assert.match(await page.innerText(".sensory"), /melone ✓ genannt/);
  if (process.env.PORTFOLIO) {
    await page.setViewportSize({ width: 1280, height: 1550 });
    await page
      .locator(".sensory")
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.locator(".sensory").screenshot({ path: "docs/sensorik.png" });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page
      .locator("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await click("[data-close]");
  await click("[data-logout]");
  await page.waitForSelector("[data-login]");
  await click("[data-login]");
  await login("a@example.org");
  await click("[data-view=mine]");
  await click("[data-workbench=reviews]");
  await click("#app [data-detail]");
  await page.waitForSelector("dialog [data-remove]");
  page.once("dialog", (d) => d.accept());
  await click("dialog [data-remove]");
  await page.waitForSelector("#app [data-remove]", { state: "hidden" });
  await click("[data-workbench=requests]");
  await page.waitForSelector("[data-review]");
  assert.equal(await page.locator("[data-workbench=admin]").count(), 0);
  s.person.role = "admin";
  await click("[data-view=mine]");
  await click("[data-workbench=profile]");
  if (await page.locator("[data-convert-account]").count())
    await click("[data-convert-account]");
  await click("[data-existing-account]");
  await page.waitForSelector("[data-dashboard]");
  await click("[data-view=market]");
  await click('article:has-text("Melonaut Test") [data-detail]');
  await page.waitForSelector("dialog [data-my-requests]");
  assert.match(await page.innerText("dialog"), /Du hast dieses Bier angefragt, aber noch nicht bewertet/);
  assert.match(await page.innerText("dialog"), /Meine Anfragen.*Bewertung schreiben/);
  await click("dialog [data-my-requests]");
  await page.waitForSelector("[data-workbench=requests][aria-pressed=true]");
  await page.waitForSelector("[data-review]");
  await click("[data-workbench=admin]");
  await page.waitForSelector(".admin-table");
  assert.equal(await page.locator("[data-admin-tab]").count(), 9);
  await click("[data-admin-tab=users]");
  await page.waitForSelector(".admin-table");
  assert.match(await page.innerText(".admin-table"), /Registrierung/);
  await click("[data-admin-tab=reports]");
  await page.waitForSelector('#admin-result p:has-text("Keine offenen Meldungen")');
  await click("[data-admin-tab=system]");
  await page.waitForSelector("#admin-result h3");
  assert.match(await page.innerText("#admin-result"), /SMTP-Relay/);
  assert.deepEqual(errors, []);
});
