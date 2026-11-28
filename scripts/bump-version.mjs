import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function formatShanghaiDateYYMMDD(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${year}${month}${day}`;
}

function parseVersionParts(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version ?? '').trim());
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = match[3];
  const dateSeq = /^(\d{6})(\d{2,})$/.exec(patch);
  if (dateSeq) {
    return { major, minor, date: Number(dateSeq[1]), seq: Number(dateSeq[2]), rawPatch: Number(patch) };
  }
  return { major, minor, date: 0, seq: 0, rawPatch: Number(patch) };
}

export function compareVersions(a, b) {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.date !== pb.date) return pa.date - pb.date;
  if (pa.seq !== pb.seq) return pa.seq - pb.seq;
  return pa.rawPatch - pb.rawPatch;
}

export function pickHighestVersion(versions) {
  let best = '';
  for (const v of versions) {
    const trimmed = String(v ?? '').trim().replace(/^v/, '');
    if (!parseVersionParts(trimmed)) continue;
    if (!best || compareVersions(trimmed, best) > 0) {
      best = trimmed;
    }
  }
  return best;
}

export function computeNextVersion(currentVersion, now = new Date()) {
  const todayCode = formatShanghaiDateYYMMDD(now);
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(currentVersion).trim());
  const major = match ? match[1] : '1';
  const minor = match ? match[2] : '0';
  const patch = match ? match[3] : '';

  let nextSeq = 1;
  const dateSeqMatch = /^(\d{6})(\d{2,})$/.exec(patch);
  if (dateSeqMatch && dateSeqMatch[1] === todayCode) {
    nextSeq = Number(dateSeqMatch[2]) + 1;
  }

  return `${major}.${minor}.${todayCode}${String(nextSeq).padStart(2, '0')}`;
}

const isCli =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const pkgUrl = new URL('../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(pkgUrl, 'utf-8'));
  const extraBases = [];
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--base' && process.argv[i + 1]) {
      extraBases.push(process.argv[i + 1]);
      i += 1;
    }
  }
  const baseVersion = pickHighestVersion([pkg.version, ...extraBases]) || pkg.version;
  const nextVersion = computeNextVersion(baseVersion);
  pkg.version = nextVersion;
  writeFileSync(pkgUrl, `${JSON.stringify(pkg, null, 2)}\n`, 'utf-8');
  process.stdout.write(`${nextVersion}\n`);
}
