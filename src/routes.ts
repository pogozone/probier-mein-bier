import { createBeer, createInquiry, createReview } from "./submissions";
import { IncomingMessage, ServerResponse } from "node:http";
import { send, parseBody, HttpError } from "./http";
import { actor, auth, notify } from "./auth";
import { base } from "./config";
import { throttle, clientIp } from "./security";
import { moderationRoute, adminReports, assertNotBlocked } from "./moderation";
import { contactUnset, contactExpired, personalExport, requestAccountDeletion } from "./privacy";
import { beers, requests, reviews, users } from "./database";
import { catalog } from "./catalog";
import { withBeerLock, deleteBeer } from "./beer-lifecycle";
import { adminRoute } from "./admin";
import { ideasRoute } from "./ideas";
import { readImage } from "./uploads";
import {
  changeFulfillment,
  requestHistory,
  fulfilledStatuses,
  appendRequestEvent,
} from "./request-lifecycle";
export async function route(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  if (req.method !== "GET") {
    if (req.headers["x-pmb"] !== "1") {
      console.warn("request_rejected: missing_app_header");
      throw new HttpError(
        403,
        "Bitte lade die Seite neu und wiederhole die Anfrage.",
      );
    }
    if (req.headers["sec-fetch-site"] === "cross-site" || (req.headers.origin && req.headers.origin !== base.origin)) {
      console.warn("request_rejected: public_origin_mismatch");
      throw new HttpError(
        403,
        "Diese Webadresse passt nicht zur Konfiguration der App. Bitte öffne die offizielle Adresse.",
      );
    }
  }
  const who = await actor(req);
  const ip = clientIp(req);
  await throttle("api:ip:" + ip, 3000, 60);
  if (who.id) await throttle("api:user:" + who.id, 180, 60);
  if (req.method !== "GET" && who.id && !url.pathname.startsWith("/api/auth/")) await throttle("write:" + who.id, 45, 600);
  if (url.pathname.startsWith("/api/auth/")) return auth(req, res, url, who);
  if (url.pathname === "/api/ideas" || url.pathname.startsWith("/api/ideas/")) return ideasRoute(req, res, url, who);
  if (url.pathname.startsWith("/api/admin/reports")) return adminReports(req, res, url, who);
  if (url.pathname.startsWith("/api/blocks") || url.pathname === "/api/reports") return moderationRoute(req,res,url,who);
  if (url.pathname.startsWith("/api/admin/"))
    return adminRoute(req, res, url, who);
  const { bootstrap, card, detail, dashboard } = catalog(who);
  if (req.method !== "GET" && !who.id)
    throw new HttpError(401, "Bitte anmelden.");
  if (url.pathname === "/api/profile/export" && req.method === "GET") {
    if (!who.id) throw new HttpError(401, "Bitte anmelden.");
    await throttle("export:" + who.id, 3, 3600);
    return send(res, 200, await personalExport(who.id));
  }
  if (url.pathname === "/api/profile" && req.method === "DELETE") {
    const body = await parseBody(req, 1024);
    if (body.confirmation !== "KONTO LÖSCHEN") throw new HttpError(400, "Bitte KONTO LÖSCHEN zur Bestätigung eingeben.");
    if (!who.recent) throw new HttpError(403, "Bitte melde dich erneut an, um dein Konto zu löschen.");
    await requestAccountDeletion(who.id);
    return send(res, 200, { ok: true });
  }
  if (url.pathname === "/api/profile" && req.method === "PATCH") {
    if (!who.sea)
      throw new HttpError(
        403,
        "Bitte melde dich mit deinem Konto an, um deine Daten zu bearbeiten.",
      );
    const body = await parseBody(req, 8192);
    const allowed = [
      "name",
      "street",
      "houseNumber",
      "postalCode",
      "city",
      "country",
    ];
    if (Object.keys(body).some((k) => !allowed.includes(k)))
      throw new HttpError(400, "Unzulässiges Profilfeld.");
    const field = (key: string, max: number, required = false) => {
      const value = body[key];
      if (
        typeof value !== "string" ||
        value.trim().length > max ||
        (required && !value.trim()) ||
        /[\x00-\x1f\x7f]/.test(value)
      )
        throw new HttpError(400, "Ungültiges Profilfeld: " + key);
      return value.trim();
    };
    const name = field("name", 60, true);
    const address = {
      street: field("street", 120),
      houseNumber: field("houseNumber", 30),
      postalCode: field("postalCode", 30),
      city: field("city", 120),
      country: field("country", 100),
    };
    await users.updateOne(
      { id: who.id, suspendedAt: { $exists: false } },
      { $set: { name, address } },
    );
    return send(res, 200, { ok: true });
  }
  if (req.method === "GET" && url.pathname === "/api/dashboard") {
    if (!who.sea) throw new HttpError(403, "SeaSpider-Anmeldung erforderlich.");
    return send(res, 200, await dashboard());
  }
  const reviewMatch = url.pathname.match(/^\/api\/reviews\/([^/]+)$/);
  if (reviewMatch && req.method === "PATCH")
    return createReview(req, res, who, reviewMatch[1]);
  if (reviewMatch && req.method === "DELETE") {
    const review = await reviews.findOne({
      id: reviewMatch[1],
      reviewerId: who.id,
    });
    if (!review) throw new HttpError(404, "Eigene Bewertung nicht gefunden.");
    return withBeerLock(review.beerId, async () => {
      if (
        !(await beers.findOne({
          id: review.beerId,
          hidden: { $ne: true },
          deleting: { $ne: true },
        })) ||
        !(await reviews.deleteOne({ id: review.id, reviewerId: who.id }))
          .deletedCount
      )
        throw new HttpError(404, "Eigene Bewertung nicht gefunden.");
      await appendRequestEvent(review.requestId, "review_removed");
      return send(res, 200, { ok: true });
    });
  }
  if (req.method === "GET" && url.pathname === "/api/bootstrap") {
    const page = Number(url.searchParams.get("page") ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 500)
      throw new HttpError(400, "Ungültige Seite.");
    const search = (url.searchParams.get("search") || "").trim();
    const workPage = Number(url.searchParams.get("workPage") || 1);
    if (search.length > 80 || !Number.isSafeInteger(workPage) || workPage < 1 || workPage > 500) throw new HttpError(400, "Ungültige Suche oder Werkbankseite.");
    return send(res, 200, await bootstrap(page, search, url.searchParams.get("available") === "1", workPage));
  }
  if (req.method === "POST" && url.pathname === "/api/beers") {
    return createBeer(req, res, who);
  }
  const beerMatch = url.pathname.match(/^\/api\/beers\/([^/]+)$/);
  if (req.method === "PATCH" && beerMatch)
    return withBeerLock(beerMatch[1], () =>
      createBeer(req, res, who, beerMatch[1]),
    );
  if (req.method === "DELETE" && beerMatch) {
    await withBeerLock(beerMatch[1], () => deleteBeer(beerMatch[1], who.id));
    return send(res, 200, { ok: true });
  }
  const imageMatch = url.pathname.match(
    /^\/api\/beers\/([^/]+)\/images\/([^/]+)$/,
  );
  if (req.method === "GET" && imageMatch) {
    const beer = await beers.findOne({
      id: imageMatch[1],
      deleting: { $ne: true },
      $or: [{ hidden: { $ne: true } }, { ownerId: who.id }],
    });
    if (!beer?.images?.includes(imageMatch[2]))
      throw new HttpError(404, "Bild nicht gefunden.");
    const data = await readImage(imageMatch[2]);
    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "Content-Length": data.length,
    });
    return res.end(data);
  }
  const visibilityMatch = url.pathname.match(
    /^\/api\/beers\/([^/]+)\/visibility$/,
  );
  if (req.method === "PATCH" && visibilityMatch) {
    const body = await parseBody(req);
    if (typeof body.hidden !== "boolean")
      throw new HttpError(400, "Sichtbarkeit muss true oder false sein.");
    return withBeerLock(visibilityMatch[1], async () => {
      if (
        body.hidden === false &&
        (await beers.findOne({
          id: visibilityMatch[1],
          ownerId: who.id,
          moderatedHidden: true,
        }))
      )
        throw new HttpError(
          409,
          "Dieses Bier wurde durch die Administration verborgen.",
        );
      const result = await beers.updateOne(
        { id: visibilityMatch[1], ownerId: who.id, deleting: { $ne: true } },
        { $set: { hidden: body.hidden as boolean } },
      );
      if (!result.matchedCount)
        throw new HttpError(404, "Eigenes Bier nicht gefunden.");
      return send(res, 200, await card(visibilityMatch[1]));
    });
  }
  if (req.method === "GET" && beerMatch) {
    const result = await detail(beerMatch[1]);
    if (!result) throw new HttpError(404, "Bier nicht gefunden.");
    return send(res, 200, result);
  }
  const availabilityMatch = url.pathname.match(
    /^\/api\/beers\/([^/]+)\/availability$/,
  );
  if (req.method === "PATCH" && availabilityMatch) {
    const body = await parseBody(req);
    if (typeof body.available !== "boolean")
      throw new HttpError(400, "Verfügbarkeit muss true oder false sein.");
    const result = await beers.updateOne(
      { id: availabilityMatch[1], ownerId: who.id, deleting: { $ne: true } },
      { $set: { available: Boolean(body.available) } },
    );
    if (!result.matchedCount)
      return send(res, 404, { error: "Bier nicht gefunden." });

    return send(res, 200, await card(availabilityMatch[1]));
  }
  if (req.method === "POST" && url.pathname === "/api/requests") {
    await throttle("inquiry:" + who.id, 15, 3600);
    await throttle("inquiry:day:" + who.id, 40, 86400);
    return createInquiry(req, res, who);
  }

  const requestMatch = url.pathname.match(/^\/api\/requests\/([^/]+)$/);
  if (requestMatch && req.method === "DELETE") {
    throw new HttpError(405, "Anfragen können nicht gelöscht werden.");
  }
  if (requestMatch && req.method === "PATCH") {
    const body = await parseBody(req);
    const incoming = await requests.findOne({ id: requestMatch[1] });
    if (!incoming) throw new HttpError(404, "Anfrage nicht gefunden.");
    return withBeerLock(incoming.beerId, async () => {
      const current = await requests.findOne({
        id: incoming.id,
        archivedAt: { $exists: false },
      });
      const beer = await beers.findOne({
        id: incoming.beerId,
        deleting: { $ne: true },
      });
      if (!current || !beer)
        throw new HttpError(404, "Anfrage nicht gefunden.");
      const status = body.status;
      const isCancel = status === "cancelled";
      if (isCancel ? current.requesterId !== who.id : beer.ownerId !== who.id)
        throw new HttpError(404, "Anfrage nicht gefunden.");
      if (current.stockOperation)
        throw new HttpError(
          409,
          "Bestandsbuchung läuft noch. Bitte später erneut versuchen.",
        );
      const completed = !!(await reviews.findOne({ requestId: current.id }));
      const pending = ["pending", "accepted"].includes(current.status);
      const now = new Date().toISOString();
      let message: string,
        recipient = current.requesterId;
      if (status === "pickup_reply") {
        await assertNotBlocked(who.id, current.requesterId);
        if (!pending || current.handover === "shipping" || contactExpired(current))
          throw new HttpError(409, "Nur bei einer offenen Abholung möglich.");
        if (
          typeof body.message !== "string" ||
          !body.message.trim() ||
          body.message.length > 2000
        )
          throw new HttpError(
            400,
            "Bitte eine Abholinformation (max. 2000 Zeichen) eingeben.",
          );
        await requests.updateOne(
          { id: current.id },
          {
            $set: {
              pickupReply: body.message.trim(),
              history: [
                ...requestHistory(current),
                { status: "pickup_reply", at: now },
              ],
            },
          },
        );
        message =
          "Es gibt neue Abholinformationen zu deinem angefragten Bier. Sie stehen in deiner Werkbank.";
      } else {
        if (completed)
          throw new HttpError(409, "Das Bier wurde bereits bewertet.");
        if (status === "undo") {
          if (!fulfilledStatuses.includes(current.status))
            throw new HttpError(
              409,
              "Nur unbewertete Übergaben oder Versendungen können korrigiert werden.",
            );
          await changeFulfillment(current, "undo", now);
          message = `Die Versand-/Übergabebestätigung für „${beer.name}“ wurde zurückgenommen.`;
        } else {
          if (!pending)
            throw new HttpError(409, "Die Anfrage wurde bereits bearbeitet.");
          if (status === "declined" || isCancel) {
            if (
              body.message != null &&
              (typeof body.message !== "string" || body.message.length > 2000)
            )
              throw new HttpError(
                400,
                "Die Nachricht darf höchstens 2000 Zeichen enthalten.",
              );
            message = isCancel
              ? `Die Anfrage zu „${beer.name}“ wurde zurückgezogen.`
              : String(body.message || "").trim() ||
                "Es tut uns leid, aber das Bier steht nicht mehr zur Verfügung.";
            if (isCancel) recipient = beer.ownerId;
            await requests.updateOne(
              { id: current.id, status: current.status },
              {
                $set: {
                  status,
                  active: false,
                  contactPurgedAt: now,
                  ...(isCancel
                    ? { cancelledAt: now }
                    : { declinedAt: now, declineMessage: message }),
                  history: [...requestHistory(current), { status, at: now }],
                },
                $unset: contactUnset,
              },
            );
          } else {
            if (status !== "shipped" && status !== "handed_over")
              throw new HttpError(400, "Ungültiger Status.");
            if (current.contactPurgedAt && current.handover === "shipping") throw new HttpError(409, "Versandadresse wurde gelöscht. Bitte eine neue Anfrage stellen.");
            if (beer.hidden)
              throw new HttpError(409, "Das Bier ist verborgen.");
            if (
              status !==
              (current.handover === "shipping" ? "shipped" : "handed_over")
            )
              throw new HttpError(
                409,
                "Die Aktion passt nicht zur vereinbarten Übergabeart.",
              );
            if ((beer.bottles ?? 0) < 1)
              throw new HttpError(
                409,
                "Keine Flasche mehr verfügbar. Bitte Bestand prüfen.",
              );
            await changeFulfillment(current, status, now);
            message =
              status === "shipped"
                ? `Dein angefragtes Bier „${beer.name}“ wurde verschickt.`
                : `Dein angefragtes Bier „${beer.name}“ wurde übergeben.`;
          }
        }
      }
      const notified = await notify(recipient, message);
      const updated = await requests.findOne(
        { id: current.id },
        { projection: { _id: 0, stockOperation: 0, reminderClaimUntil: 0 } },
      );
      return send(res, 200, { ...updated, notified });
    });
  }

  if (req.method === "POST" && url.pathname === "/api/reviews") {
    return createReview(req, res, who);
  }
  throw new HttpError(404, "Nicht gefunden.");
}
