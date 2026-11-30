# Security Policy

## Architecture & Security Boundaries

HamsterStash is a local-first Progressive Web App (PWA):

- **Local Persistence**: Financial records, accounts, categories, and attachments are stored locally in the browser's IndexedDB.
- **End-to-End Encrypted Sync (Optional)**: When enabled, WebDAV sync shards and attachments are encrypted client-side using Web Crypto (`AES-256-GCM` with `PBKDF2` key derivation) before leaving the device. Passphrases are never transmitted to any server.
- **Local Credential Protection**: Stored WebDAV passwords and sync passphrases are wrapped locally via Web Crypto and can optionally be gated behind platform WebAuthn Passkeys.
- **WebDAV CORS Proxy**: The Cloudflare Pages Function (`functions/api/webdav/`) is strictly scoped to same-origin HTTPS WebDAV forwarding with private-network/SSRF blocking and header/method allowlists; it does not persist credentials or user data.

## Reporting a Vulnerability

If you discover a security vulnerability (especially regarding client-side cryptography, credential storage, or the WebDAV proxy boundary):

1. **Do not open a public GitHub Issue** with exploit details.
2. Report privately via **GitHub Security Advisories** ("Report a vulnerability" in the repository Security tab).
3. Include reproduction steps, affected file paths or commit hash, and potential impact.

Reports will be reviewed and patched on a best-effort basis.
