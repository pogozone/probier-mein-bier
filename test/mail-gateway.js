const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const http = require('node:http');
const { createGatewayClient } = require('../dist/mail-gateway');

test('Der zentrale Maildienst bestätigt Versand und meldet Ablehnungen', async (t) => {
  const token = 'a'.repeat(64);
  const message = {
    to: 'test@example.org',
    subject: 'Anmeldecode',
    text: '123456',
  };
  const received = [];
  let status = 200;
  const server = http
    .createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      received.push([
        req.method,
        req.url,
        req.headers.authorization,
        JSON.parse(Buffer.concat(chunks)),
      ]);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: status === 200,
          code: status === 200 ? 'accepted' : 'smtp_delivery_failed',
        }),
      );
    })
    .listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/send.php';
  assert.equal(createGatewayClient({ MAIL_GATEWAY_URL: url }), null);
  const send = createGatewayClient({
    MAIL_GATEWAY_URL: url,
    MAIL_GATEWAY_TOKEN: token,
  });
  await send(message);
  assert.deepEqual(received, [
    ['POST', '/send.php', 'Bearer ' + token, message],
  ]);
  status = 502;
  await assert.rejects(send(message), /mail_gateway_rejected/);
});
