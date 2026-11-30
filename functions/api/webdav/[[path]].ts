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
    const ipv6 = host.slice(1, -1);
    if (
      ipv6 === '::' ||
      ipv6 === '::1' ||
      ipv6 === '0:0:0:0:0:0:0:0' ||
      ipv6 === '0:0:0:0:0:0:0:1' ||
      ipv6.startsWith('fc') ||
      ipv6.startsWith('fd') ||
      ipv6.startsWith('fe8') ||
      ipv6.startsWith('fe9') ||
      ipv6.startsWith('fea') ||
      ipv6.startsWith('feb') ||
      ipv6.startsWith('ff') ||
      ipv6.startsWith('::ffff:') ||
      ipv6.startsWith('0:0:0:0:0:ffff:')
    ) {
      return true;
    }
    return false;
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

  return true;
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

  try {
    let currentUrl = targetCheck.url;
    let bodyBuffer: ArrayBuffer | undefined;
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.body) {
      bodyBuffer = await request.arrayBuffer();
    }

    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const hopHeaders = new Headers(forwardHeaders);
      hopHeaders.set('Host', currentUrl.host);

      const fetchOptions: RequestInit = {
        method: request.method,
        headers: hopHeaders,
        redirect: 'manual',
      };

      if (bodyBuffer !== undefined && bodyBuffer.byteLength > 0) {
        fetchOptions.body = bodyBuffer;
      }

      response = await fetch(currentUrl.toString(), fetchOptions);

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
