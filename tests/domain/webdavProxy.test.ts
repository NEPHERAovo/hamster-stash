import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  onRequest,
  validateWebDavTargetUrl,
  isSameOriginProxyRequest,
} from '../../functions/api/webdav/[[path]]';

describe('Cloudflare WebDAV proxy security boundaries', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects non-HTTPS, private IPs, loopback, metadata hosts, and restricted ports', () => {
    const blockedUrls = [
      '',
      'http://dav.jianguoyun.com/dav/',
      'file:///etc/passwd',
      'https://user:pass@dav.jianguoyun.com/dav/',
      'https://localhost/dav/',
      'https://api.localhost/dav/',
      'https://nas.local/dav/',
      'https://service.internal/dav/',
      'https://127.0.0.1/dav/',
      'https://10.0.0.1/dav/',
      'https://172.16.0.1/dav/',
      'https://192.168.1.10/dav/',
      'https://169.254.169.254/latest/meta-data/',
      'https://100.64.0.1/dav/',
      'https://[::1]/dav/',
      'https://[fc00::1]/dav/',
      'https://[fe80::1]/dav/',
      'https://[::ffff:127.0.0.1]/dav/',
      'https://[::7f00:1]/dav/',
      'https://[::127.0.0.1]/dav/',
      'https://[64:ff9b::127.0.0.1]/dav/',
      'https://[64:ff9b::7f00:1]/dav/',
      'https://[100::1]/dav/',
      'https://metadata.google.internal/',
      'https://dav.jianguoyun.com:22/dav/',
      'https://dav.jianguoyun.com:80/dav/',
    ];

    for (const url of blockedUrls) {
      expect(validateWebDavTargetUrl(url).ok, `expected blocked: ${url}`).toBe(false);
    }
  });

  it('allows valid public HTTPS WebDAV targets including standard 443 and high custom ports', () => {
    const allowedUrls = [
      'https://dav.jianguoyun.com/dav/hamsterstash/manifest.json',
      'https://dav.jianguoyun.com:443/dav/',
      'https://my-nas.example.com:5006/home/hamsterstash/',
      'https://cloud.example.org:8443/remote.php/dav/files/alice/',
    ];

    for (const url of allowedUrls) {
      expect(validateWebDavTargetUrl(url).ok, `expected allowed: ${url}`).toBe(true);
    }
  });

  it('rejects cross-origin and non-XMLHttpRequest calls', async () => {
    const crossOriginReq = new Request('https://stash.example.com/api/webdav', {
      method: 'GET',
      headers: {
        Origin: 'https://evil.example.net',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.jianguoyun.com/dav/manifest.json',
      },
    });
    expect(isSameOriginProxyRequest(crossOriginReq)).toBe(false);
    const crossOriginResp = await onRequest({ request: crossOriginReq });
    expect(crossOriginResp.status).toBe(403);
    expect(crossOriginResp.headers.get('Access-Control-Allow-Origin')).toBe('https://stash.example.com');

    const missingXhrReq = new Request('https://stash.example.com/api/webdav', {
      method: 'GET',
      headers: {
        Origin: 'https://stash.example.com',
        'X-Target-URL': 'https://dav.jianguoyun.com/dav/manifest.json',
      },
    });
    const missingXhrResp = await onRequest({ request: missingXhrReq });
    expect(missingXhrResp.status).toBe(403);

    const disallowedMethodReq = new Request('https://stash.example.com/api/webdav', {
      method: 'POST',
      headers: {
        Origin: 'https://stash.example.com',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.jianguoyun.com/dav/manifest.json',
      },
    });
    const disallowedMethodResp = await onRequest({ request: disallowedMethodReq });
    expect(disallowedMethodResp.status).toBe(405);
  });

  it('forwards only allowlisted headers and strips sensitive response headers', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('{"ok":true}', {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          ETag: '"abc123"',
          'Set-Cookie': 'session=secret',
          'WWW-Authenticate': 'Basic realm="dav"',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const req = new Request('https://stash.example.com/api/webdav', {
      method: 'PROPFIND',
      headers: {
        Origin: 'https://stash.example.com',
        'Sec-Fetch-Site': 'same-origin',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.jianguoyun.com/dav/',
        Authorization: 'Basic dXNlcjpwYXNz',
        Depth: '0',
        Cookie: 'local_session=should_not_forward',
        'X-Custom-Noise': 'strip-me',
      },
    });

    const resp = await onRequest({ request: req });
    expect(resp.status).toBe(200);
    expect(await resp.text()).toBe('{"ok":true}');
    expect(resp.headers.get('Access-Control-Allow-Origin')).toBe('https://stash.example.com');
    expect(resp.headers.get('ETag')).toBe('"abc123"');
    expect(resp.headers.get('Set-Cookie')).toBeNull();
    expect(resp.headers.get('WWW-Authenticate')).toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [targetUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(targetUrl).toBe('https://dav.jianguoyun.com/dav/');
    expect(init.redirect).toBe('manual');
    const forwarded = init.headers as Headers;
    expect(forwarded.get('authorization')).toBe('Basic dXNlcjpwYXNz');
    expect(forwarded.get('depth')).toBe('0');
    expect(forwarded.get('cookie')).toBeNull();
    expect(forwarded.get('x-custom-noise')).toBeNull();
    expect(forwarded.get('x-target-url')).toBeNull();
  });

  it('blocks SSRF via upstream redirect to private addresses and strips auth on cross-origin redirect', async () => {
    const ssrfRedirectFetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
      })
    );
    vi.stubGlobal('fetch', ssrfRedirectFetch);

    const req = new Request('https://stash.example.com/api/webdav', {
      method: 'GET',
      headers: {
        Origin: 'https://stash.example.com',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.example.com/dav/manifest.json',
        Authorization: 'Basic dXNlcjpwYXNz',
      },
    });

    const blockedResp = await onRequest({ request: req });
    expect(blockedResp.status).toBe(403);
    expect(ssrfRedirectFetch).toHaveBeenCalledTimes(1);

    const crossOriginRedirectFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { Location: 'https://cdn.other-host.com/file.json' },
        })
      )
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', crossOriginRedirectFetch);

    const resp2 = await onRequest({ request: req });
    expect(resp2.status).toBe(200);
    expect(crossOriginRedirectFetch).toHaveBeenCalledTimes(2);
    const secondHeaders = (crossOriginRedirectFetch.mock.calls[1][1] as RequestInit).headers as Headers;
    expect(secondHeaders.get('authorization')).toBeNull();
  });

  it('rejects non-browser requests missing Origin, Referer, and same-origin Sec-Fetch-Site', async () => {
    const bareReq = new Request('https://stash.example.com/api/webdav', {
      method: 'GET',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.jianguoyun.com/dav/manifest.json',
      },
    });
    expect(isSameOriginProxyRequest(bareReq)).toBe(false);
    const bareResp = await onRequest({ request: bareReq });
    expect(bareResp.status).toBe(403);

    const sameOriginSecFetchReq = new Request('https://stash.example.com/api/webdav', {
      method: 'GET',
      headers: {
        'Sec-Fetch-Site': 'same-origin',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.jianguoyun.com/dav/manifest.json',
      },
    });
    expect(isSameOriginProxyRequest(sameOriginSecFetchReq)).toBe(true);
  });

  it('rejects oversized bodies, converts 303 redirects to GET, and returns 504 on timeout', async () => {
    const oversizedReq = new Request('https://stash.example.com/api/webdav', {
      method: 'PUT',
      headers: {
        Origin: 'https://stash.example.com',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.example.com/dav/big.bin',
        'Content-Length': String(25 * 1024 * 1024),
      },
      body: 'small',
    });
    const oversizedResp = await onRequest({ request: oversizedReq });
    expect(oversizedResp.status).toBe(413);

    const redirect303Fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 303,
          headers: { Location: 'https://dav.example.com/dav/result.json' },
        })
      )
      .mockResolvedValueOnce(new Response('{"done":true}', { status: 200 }));
    vi.stubGlobal('fetch', redirect303Fetch);

    const putReq = new Request('https://stash.example.com/api/webdav', {
      method: 'PUT',
      headers: {
        Origin: 'https://stash.example.com',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.example.com/dav/upload.json',
        'Content-Type': 'application/json',
      },
      body: '{"a":1}',
    });
    const putResp = await onRequest({ request: putReq });
    expect(putResp.status).toBe(200);
    const secondInit = redirect303Fetch.mock.calls[1][1] as RequestInit;
    expect(secondInit.method).toBe('GET');
    expect(secondInit.body).toBeUndefined();

    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortErr));
    const timeoutReq = new Request('https://stash.example.com/api/webdav', {
      method: 'GET',
      headers: {
        Origin: 'https://stash.example.com',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Target-URL': 'https://dav.example.com/dav/slow.json',
      },
    });
    const timeoutResp = await onRequest({ request: timeoutReq });
    expect(timeoutResp.status).toBe(504);
  });
});
