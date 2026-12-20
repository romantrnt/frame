// Implements the message protocol of WebTorrent's MIT-licensed worker-server.js.
// Copyright (c) WebTorrent LLC and contributors. License in docs/WEBTORRENT-LICENSE.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const scope = new URL(self.registration.scope);
  const prefix = scope.pathname + 'webtorrent/';
  if (url.origin !== scope.origin || !url.pathname.startsWith(prefix)) return;
  if (url.pathname === prefix + 'keepalive/') {
    event.respondWith(new Response());
  } else if (url.pathname === prefix + 'cancel/') {
    event.respondWith(new Response(new ReadableStream()));
  } else {
    event.respondWith(serve(event));
  }
});

async function serve(event) {
  // Only the window that opened the stream may answer its range requests.
  const owner = event.clientId && (await self.clients.get(event.clientId));
  if (!owner) return new Response(null, { status: 404 });
  const { port1, port2 } = new MessageChannel();
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    port1.postMessage(false);
    port1.close();
  };
  const read = (timeout, send) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        close();
        reject(new Error('Torrent stream timed out'));
      }, timeout);
      port1.onmessage = ({ data }) => {
        clearTimeout(timer);
        port1.onmessage = null;
        resolve(data);
      };
      send();
    });
  let response;
  try {
    response = await read(3500, () => {
      const { url, method, headers, destination } = event.request;
      owner.postMessage(
        {
          url,
          method,
          headers: Object.fromEntries(headers),
          scope: self.registration.scope,
          destination,
          type: 'webtorrent',
        },
        [port2],
      );
    });
  } catch {
    close();
    return new Response(null, { status: 503 });
  }
  if (response.body !== 'STREAM') {
    close();
    return new Response(event.request.method === 'HEAD' ? null : response.body, response);
  }
  return new Response(
    new ReadableStream({
      async pull(controller) {
        try {
          const chunk = await read(28_000, () => port1.postMessage(true));
          if (closed) return;
          if (chunk) controller.enqueue(chunk);
          else {
            controller.close();
            close();
          }
        } catch (error) {
          controller.error(error);
        }
      },
      cancel: close,
    }),
    response,
  );
}
