function createNonce() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function onRequest({ request, next }) {
  const response = await next();
  const headers = new Headers(response.headers);

  // Mantém compatibilidade com fluxos legítimos que usam pop-ups.
  headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  headers.set("X-Frame-Options", "SAMEORIGIN");

  // HSTS em todas as respostas HTTPS; rollout inicial curto para validar subdomínios.
  if (new URL(request.url).protocol === "https:") {
    headers.set("Strict-Transport-Security", "max-age=300");
  }

  const contentType = response.headers.get("Content-Type") || "";
  if (!contentType.toLowerCase().includes("text/html")) {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }

  const nonce = createNonce();
  const policy = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types osr osr-script",
    "frame-ancestors 'self'",
    "form-action 'self' https:",
    `script-src 'nonce-${nonce}' 'strict-dynamic' https:`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self' https://radar-ia-api.boaescolha65.workers.dev https://*.google.com https://*.googleapis.com https://*.googlesyndication.com https://*.doubleclick.net https://*.gstatic.com https://*.google-analytics.com https://*.fundingchoicesmessages.google.com",
    "frame-src 'self' https://*.google.com https://*.googlesyndication.com https://*.doubleclick.net https://fundingchoicesmessages.google.com https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com",
    "media-src 'self' blob: https:",
    "upgrade-insecure-requests"
  ].join("; ");

  headers.set("Content-Security-Policy", policy);
  headers.set("X-Content-Type-Options", "nosniff");
  // Nonces must never be reused from a shared HTML cache.
  headers.set("Cache-Control", "private, no-store, no-cache, max-age=0");
  headers.set("CDN-Cache-Control", "no-store");
  headers.set("Cloudflare-CDN-Cache-Control", "no-store");

  const securedResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });

  return new HTMLRewriter()
    .on("script", {
      element(element) {
        element.setAttribute("nonce", nonce);
      }
    })
    .transform(securedResponse);
}
