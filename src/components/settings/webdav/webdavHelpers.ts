import type { WebDavConfig, WebDavProxyMode } from '../../../domain/sync/webdavClient';
import { formatMonthDayTime } from '../../../utils/date';

export interface WebDavDraft {
  url: string;
  username: string;
  password: string;
  syncPath: string;
  proxyMode: WebDavProxyMode;
  customProxyUrl: string;
  customHeadersText: string;
}

export const EMPTY_WEBDAV_DRAFT: WebDavDraft = {
  url: '',
  username: '',
  password: '',
  syncPath: '',
  proxyMode: 'builtin',
  customProxyUrl: '',
  customHeadersText: '',
};

export interface WebDavPreset {
  name: string;
  url: string;
  syncPath: string;
  proxyMode: WebDavProxyMode;
  match: (url: string) => boolean;
}

export const WEBDAV_PRESETS: WebDavPreset[] = [
  {
    name: '坚果云',
    url: 'https://dav.jianguoyun.com/dav/',
    syncPath: 'hamsterstash',
    proxyMode: 'builtin',
    match: (u) => u.includes('jianguoyun.com'),
  },
  {
    name: 'Alist',
    url: 'http://localhost:5244/dav/',
    syncPath: 'hamsterstash',
    proxyMode: 'direct',
    match: (u) => u.includes(':5244'),
  },
  {
    name: 'InfiniCLOUD',
    url: 'https://ACCOUNT.teracloud.jp/dav/',
    syncPath: 'hamsterstash',
    proxyMode: 'builtin',
    match: (u) => u.includes('teracloud.jp'),
  },
  {
    name: 'Nextcloud',
    url: 'https://cloud.example.com/remote.php/dav/files/USER/',
    syncPath: 'hamsterstash',
    proxyMode: 'direct',
    match: (u) => u.includes('/remote.php/dav/'),
  },
  {
    name: '群晖 NAS',
    url: 'https://nas-ip:5006/home/',
    syncPath: 'hamsterstash',
    proxyMode: 'direct',
    match: (u) => u.includes(':5006'),
  },
];

export const PLACEHOLDER_URL_PATTERN =
  /(?:ACCOUNT\.teracloud\.jp|cloud\.example\.com|\/files\/USER\/|\/\/nas-ip[:/])/;

export const WORKER_SCRIPT_SNIPPET = `export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET,HEAD,POST,PUT,DELETE,OPTIONS,PROPFIND,MKCOL,MOVE,COPY,LOCK,UNLOCK',
          'Access-Control-Allow-Headers': '*',
        }
      });
    }
    const target = req.headers.get('x-target-url') || new URL(req.url).searchParams.get('url');
    if (!target) return new Response('Missing target', { status: 400 });
    const h = new Headers(req.headers);
    h.set('Host', new URL(target).host);
    const resp = await fetch(target, { method: req.method, headers: h, body: req.body });
    const rh = new Headers(resp.headers);
    rh.set('Access-Control-Allow-Origin', '*');
    rh.set('Access-Control-Allow-Headers', '*');
    rh.delete('www-authenticate');
    return new Response(resp.body, { status: resp.status, headers: rh });
  }
};`;

export function areConfigsEqual(a: WebDavConfig | null, b: WebDavConfig): boolean {
  if (!a) return false;
  const headersA = JSON.stringify(a.customHeaders || {});
  const headersB = JSON.stringify(b.customHeaders || {});
  return (
    (a.url || '') === (b.url || '') &&
    (a.username || '') === (b.username || '') &&
    (a.password || '') === (b.password || '') &&
    (a.syncPath || '') === (b.syncPath || '') &&
    (a.proxyMode || 'builtin') === (b.proxyMode || 'builtin') &&
    (a.customProxyUrl || '') === (b.customProxyUrl || '') &&
    headersA === headersB
  );
}

export function parseHeaders(text: string): Record<string, string> | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try {
    const json = JSON.parse(trimmed);
    if (typeof json === 'object' && json !== null) {
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(json)) {
        if (k.trim() && v) result[k.trim()] = String(v).trim();
      }
      return Object.keys(result).length > 0 ? result : undefined;
    }
  } catch {
    const result: Record<string, string> = {};
    for (const line of trimmed.split('\n')) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k && v) result[k] = v;
      }
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  return undefined;
}

export function formatSyncTime(iso?: string | null): string {
  if (!iso) return '从未同步';
  return formatMonthDayTime(iso) || iso;
}
