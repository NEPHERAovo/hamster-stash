interface EventContext {
  request: Request;
}

const ALLOWED_METHODS = new Set([
  'GET',
  'HEAD',
  'PUT',
  'DELETE',
  'PROPFIND',
  'MKCOL',
  'MOVE',
  'COPY',
  'LOCK',
  'UNLOCK',
  'OPTIONS',
]);

const ALLOWED_REQUEST_HEADERS = new Set([
  'authorization',
  'content-type',
  'content-length',
  'accept',
  'depth',
  'if-match',
  'if-none-match',
  'if-modified-since',
  'if-unmodified-since',
  'lock-token',
  'timeout',
  'destination',
  'overwrite',
  'range',
]);

const ALLOWED_RESPONSE_HEADERS = new Set([
  'content-type',
  'content-length',
  'etag',
  'last-modified',
  'dav',
  'allow',
  'cache-control',
  'content-encoding',
  'lock-token',
]);

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 30_000;

const ALLOW_METHODS_HEADER = Array.from(ALLOWED_METHODS).join(', ');
const ALLOW_HEADERS_HEADER =
  'Authorization, Content-Type, Depth, If-Match, If-None-Match, Lock-Token, Timeout, Destination, Overwrite, X-Target-URL, X-Requested-With';

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  const [a, b, c] = nums;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function expandIpv6ToHextets(rawIpv6: string): number[] | null {
  const zoneIndex = rawIpv6.indexOf('%');
  const ipv6 = zoneIndex >= 0 ? rawIpv6.slice(0, zoneIndex) : rawIpv6;
  if (!ipv6) return null;

  let normalized = ipv6;
  const lastColon = ipv6.lastIndexOf(':');
  const tail = lastColon >= 0 ? ipv6.slice(lastColon + 1) : '';
  if (tail.includes('.')) {
    const parts = tail.split('.');
    if (parts.length !== 4) return null;
    const octets = parts.map((p) => Number(p));
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${ipv6.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (!part) return [];
    const groups = part.split(':');
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const full = parseGroups(halves[0]);
    return full && full.length === 8 ? full : null;
  }

  const left = parseGroups(halves[0]);
  const right = parseGroups(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isBlockedIpv6(ipv6: string): boolean {
  const hextets = expandIpv6ToHextets(ipv6);
  if (!hextets) return true;

  const [h0, h1, h2, h3] = hextets;
  if (h0 === 0) return true;
  if (h0 === 0x0064 && h1 === 0xff9b) return true;
  if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true;
  if ((h0 & 0xfe00) === 0xfc00) return true;
  if ((h0 & 0xffc0) === 0xfe80) return true;
  if ((h0 & 0xff00) === 0xff00) return true;
  return false;
}

function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/\.+$/, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.goog' ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  if (host.startsWith('[') && host.endsWith(']')) {
    return isBlockedIpv6(host.slice(1, -1));
  }

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return isPrivateOrReservedIpv4(host);
  }

  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }

  return false;
}

export function validateWebDavTargetUrl(rawUrl: string | null): { ok: true; url: URL } | { ok: false; error: string } {
  if (!rawUrl || !rawUrl.trim()) {
    return { ok: false, error: 'Missing X-Target-URL header' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid target URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS WebDAV targets are allowed' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials must not be embedded in target URL' };
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535 || (portNum < 1024 && portNum !== 443)) {
      return { ok: false, error: 'Blocked target port' };
    }
  }

  if (isBlockedHostname(parsed.hostname)) {
    return { ok: false, error: 'Target host is not allowed' };
  }

  return { ok: true, url: parsed };
}

export function isSameOriginProxyRequest(request: Request): boolean {
  const requestOrigin = new URL(request.url).origin;

  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  const originHeader = request.headers.get('origin');
  if (originHeader) {
    return originHeader === requestOrigin;
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader) {
    try {
      return new URL(refererHeader).origin === requestOrigin;
    } catch {
      return false;
    }
  }

  return secFetchSite === 'same-origin';
}

function buildCorsHeaders(requestOrigin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': requestOrigin,
    'Access-Control-Allow-Methods': ALLOW_METHODS_HEADER,
    'Access-Control-Allow-Headers': ALLOW_HEADERS_HEADER,
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonError(status: number, error: string, requestOrigin: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...buildCorsHeaders(requestOrigin),
    },
  });
}

export async function onRequest(context: EventContext): Promise<Response> {
  const { request } = context;
  const requestOrigin = new URL(request.url).origin;

  if (!isSameOriginProxyRequest(request)) {
    return jsonError(403, 'Cross-origin proxy requests are forbidden', requestOrigin);
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(requestOrigin),
    });
  }

  if (!ALLOWED_METHODS.has(request.method)) {
    return jsonError(405, 'HTTP method not allowed for WebDAV proxy', requestOrigin);
  }

  if (request.headers.get('x-requested-with') !== 'XMLHttpRequest') {
    return jsonError(403, 'Missing required X-Requested-With header', requestOrigin);
  }

  const targetCheck = validateWebDavTargetUrl(request.headers.get('x-target-url'));
  if (!targetCheck.ok) {
    return jsonError(400, targetCheck.error, requestOrigin);
  }

  const destinationHeader = request.headers.get('destination');
  if (destinationHeader) {
    const destCheck = validateWebDavTargetUrl(destinationHeader);
    if (!destCheck.ok) {
      return jsonError(400, 'Invalid Destination header', requestOrigin);
    }
  }

  const forwardHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    if (ALLOWED_REQUEST_HEADERS.has(key.toLowerCase())) {
      forwardHeaders.set(key, value);
    }
  }

  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_BODY_BYTES) {
      return jsonError(413, 'Request body exceeds WebDAV proxy limit', requestOrigin);
    }
  }

  try {
    let currentUrl = targetCheck.url;
    let hopMethod = request.method;
    let bodyBuffer: ArrayBuffer | undefined;
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.body) {
      bodyBuffer = await request.arrayBuffer();
      if (bodyBuffer.byteLength > MAX_BODY_BYTES) {
        return jsonError(413, 'Request body exceeds WebDAV proxy limit', requestOrigin);
      }
    }

    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const hopHeaders = new Headers(forwardHeaders);
      hopHeaders.set('Host', currentUrl.host);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

      const fetchOptions: RequestInit = {
        method: hopMethod,
        headers: hopHeaders,
        redirect: 'manual',
        signal: controller.signal,
      };

      if (bodyBuffer !== undefined && bodyBuffer.byteLength > 0) {
        fetchOptions.body = bodyBuffer;
      }

      try {
        response = await fetch(currentUrl.toString(), fetchOptions);
      } finally {
        clearTimeout(timeoutId);
      }

      if (!REDIRECT_STATUSES.has(response.status)) {
        break;
      }

      const location = response.headers.get('location');
      if (!location || hop === MAX_REDIRECTS) {
        break;
      }

      let resolvedNext: URL;
      try {
        resolvedNext = new URL(location, currentUrl);
      } catch {
        return jsonError(502, 'Invalid redirect location from upstream', requestOrigin);
      }

      const nextCheck = validateWebDavTargetUrl(resolvedNext.toString());
      if (!nextCheck.ok) {
        return jsonError(403, 'Blocked redirect target', requestOrigin);
      }

      if (nextCheck.url.origin !== currentUrl.origin) {
        forwardHeaders.delete('authorization');
      }

      if (response.status === 303 && hopMethod !== 'GET' && hopMethod !== 'HEAD') {
        hopMethod = 'GET';
        bodyBuffer = undefined;
        forwardHeaders.delete('content-type');
        forwardHeaders.delete('content-length');
      }

      currentUrl = nextCheck.url;
    }

    if (!response) {
      return jsonError(502, 'WebDAV proxy received no upstream response', requestOrigin);
    }

    const responseHeaders = new Headers();
    for (const [key, value] of response.headers.entries()) {
      if (ALLOWED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        responseHeaders.set(key, value);
      }
    }
    for (const [key, value] of Object.entries(buildCorsHeaders(requestOrigin))) {
      responseHeaders.set(key, value);
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return jsonError(504, 'WebDAV upstream request timed out', requestOrigin);
    }
    return new Response(
      JSON.stringify({
        error: 'WebDAV proxy forward failed',
        message: err instanceof Error ? err.message : String(err),
      }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json',
          ...buildCorsHeaders(requestOrigin),
        },
      }
    );
  }
}
