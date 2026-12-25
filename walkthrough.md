# Security Summary

**Reviewed Areas**: Server API, Auth & 2FA, CSRF/CORS/WAF, Media Uploads, Catalog & Cart Guards, Vault Sync, Backups, Firestore Rules  
**Issues Resolved in This Hardening Pass**: 10  

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Assistant Catalog Poisoning | `server/catalogGuard.ts` | 357 | Unknown/fabricated client products were kept and several product fields could fall back to client values. | Critical | Fixed | Strictly drops any ID absent from server catalog, excludes inactive products and hidden categories, deduplicates IDs, uses exclusively server attributes, and logs/alerts on tampering. |
| CSRF & Spoofed Proxy Host | `server/wafMiddleware.ts` | 269 | Mutating admin requests missing both `Origin` and `Referer` passed, `X-Forwarded-Host` was trusted, and CORS/preflight needed strict allowlisting. | High | Fixed | Requires `Origin` or `Referer` on mutating `/api/admin/*` requests, validates full `protocol + host + port` against `ALLOWED_ORIGINS`, `APP_URL`, and `Host` only (ignores `X-Forwarded-Host`), enforces strict API CSP/no-store headers, and rejects untrusted `OPTIONS` preflights with `403`. |
| 2FA Verification, Replay & Session Lifecycle | `server/securityStore.ts`, `server/totp.ts` | 905 | Login marked `twoFactorVerified: true` when 2FA was disabled, TOTP codes had no replay block, 2FA/password flows missed lockout checks or session rotation/revocation, and disabling 2FA left sessions active. | High | Fixed | Added step-tracking TOTP replay protection (`verifyTotpCodeWithStep` + `lastUsedTotpStep`), honest `twoFactorVerified: false` when 2FA is off, enforcement rejecting unverified sessions whenever 2FA is enabled, lockout checks on all 2FA/password actions, explicit session revocation store, session rotation on password change, and full session revocation on 2FA disable. |
| Production Secret Boundaries | `server/securityStore.ts`, `server.ts` | 147 | Plaintext `ADMIN_PASSWORD` and ephemeral signing keys could run in production when `ADMIN_SESSION_SECRET` was missing or weak. | High | Fixed | Added `validateProductionSecurityConfig()` blocking production startup unless a strong fixed `ADMIN_SESSION_SECRET` (32+ chars) is set and plaintext `ADMIN_PASSWORD` is absent; disabled ephemeral signing key fallback in production. |
| Layered Auth/2FA/Recovery Throttling | `server.ts` | 209 | Auth, 2FA, and bootstrap/recovery routes shared looser limits. | Medium | Fixed | Added dedicated sliding-window limiters: `authLimiter` (10/min), `twoFactorLimiter` (8/min), and `recoveryLimiter` (5/min), plus a pluggable `RateLimitStore` interface for future Redis multi-instance deployment. |
| Vault Key Separation & Sync Integrity | `server/securityStore.ts`, `src/lib/adminVaultSync.ts` | 560 | Raw `vaultKeyHex` was exported and stored alongside `twoFactorSecretEnc`, and sync equality compared only `recoveryCodeHashes.length`. | High | Fixed | Stopped exporting or saving `vaultKeyHex` with encrypted 2FA data, validated `scrypt` and AES-GCM envelope formats (`isValidVaultPayloadShape`), compared all security fields and hash values (`areVaultPayloadsEquivalent`), and blocked older/incomplete local state from overwriting a valid cloud 2FA vault. |
| Double-Extension & Null-Byte Uploads | `server/mediaValidator.ts` | 3 | Filenames with dangerous double extensions (e.g., `shell.php.jpg`) or null bytes needed explicit blocking alongside magic-byte checks. | Medium | Fixed | Added `DANGEROUS_DOUBLE_EXTENSION` and `\0` null-byte rejection in addition to extension allow/block lists, MIME matching, magic-byte inspection, and embedded script/executable detection. |
| Backup Secret Stripping & File Modes | `server/securityStore.ts` | 113 | Backups needed defensive secret stripping and `.security/` files needed strict POSIX permissions enforced. | Medium | Fixed | Added recursive `stripSecretsForBackup()` before SHA-256 hashing/writing and enforced `0o700` on `.security/` + `backups/` and `0o600` on credential/state/key files. |
| Firestore Rules Hardening (Local Only) | `firestore.rules` | 14 | Secondary admins could create/delete admins, `isValidDateKey` accepted impossible dates (`2026-02-31`), `dailyVisits`/`searchStats`/`productSearches` lacked caps or product existence checks, `flyers` lacked category `existsAfter()`, `recoveryCodeHashes` only checked index 0, and `adminVault` allowed plaintext `twoFactorSecretEnc` or co-located `vaultKeyHex`. | High | Fixed Locally (Not Deployed) | Restricted admin `create`/`delete` to `isOwnerAdmin()`, rejected impossible calendar dates, validated all list/hash indices, added counter caps and existence checks, required `iv:tag:cipher` on `twoFactorSecretEnc`, and blocked co-locating `vaultKeyHex` with `twoFactorSecretEnc`. Linted cleanly via `eslint firestore.rules`. |
| Automated Hardening Verification | `tests/securityHardening.test.ts` | 1 | Needed an executable, isolated automated suite verifying both attack blocking and normal flows without touching live data or `.security/`. | Medium | Fixed | Added 24 isolated automated tests covering catalog poisoning, cart tampering, auth/CSRF/CORS, prod config validation, session revocation/rotation, 2FA replay & recovery reuse, uploads, WAF, backups, lockout, headers, vault checks, and file permissions. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Authoritative Catalog & Cart | `server/catalogGuard.ts` | Fake products are dropped, inactive/hidden items are excluded, and prices/attributes come exclusively from server catalog state. |
| Session & 2FA Integrity | `server/securityStore.ts`, `server/totp.ts`, `src/lib/adminSecurityClient.ts` | Signed Bearer tokens live only in JS memory, bind to User-Agent, rotate on password change, revoke immediately on logout/2FA disable, and enforce TOTP replay protection + 15-min idle / 8-hour max timeouts. |
| Backups & Checksums | `server/securityStore.ts` | Secret keys are stripped recursively before hashing; `readBackupById` rejects path traversal and tampered files via SHA-256 verification. |
| Firestore Rules Syntax | `firestore.rules` | `npm run lint:rules` (`eslint firestore.rules`) passes with 0 errors and 0 warnings. Emulator execution remains blocked in this container due to missing Java/JVM. |
| Build & Type Safety | `package.json`, `server.ts`, `src/` | `tsc --noEmit`, `vite build`, `npm run test:images`, `npm run test:delta-sync`, and `npx tsx tests/securityHardening.test.ts` (24/24) all pass cleanly. |

## PoC Verification

### Assistant Catalog Poisoning & Fake Product Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Client-Side Catalog/Price Spoofing |
| Impact | Critical |
| Affected File | `server/catalogGuard.ts:357` |
| Test Scenario | Passed a fabricated product ID (`fake-product-999`, price `0.01`) and a real product with tampered price, oldPrice, name, unit, weight, brand, category, offer flag, and branches to `enforceAuthoritativeAssistantCatalog` (`T01`–`T03`). |

#### How It Was Fixed
Dropped all IDs missing from the authoritative server catalog, filtered out inactive items and hidden categories, deduplicated IDs, replaced every attribute strictly with server values, and recorded security logs and alerts.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `fake-product-999` is checked against `byId` map | Missing → dropped (`droppedFakeCount = 1`) |
| 2 | Tampered `prod-olive-1` fields are compared against server record | Overridden (`overriddenCount = 1`) |
| 3 | Security event logged and alert raised | **Handled Safely** |

#### Conclusion
**Fix Verified** - Automated tests `T01`, `T02`, and `T03` passed with exact server values returned and zero fabricated/hidden/duplicate items leaked.

### Missing-Origin CSRF & Spoofed `X-Forwarded-Host`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin Request Forgery |
| Impact | High |
| Affected File | `server/wafMiddleware.ts:269` |
| Test Scenario | Sent mutating `POST /api/admin/audit-action` with no `Origin`/`Referer`, with `Origin: https://evil.example` + spoofed `X-Forwarded-Host: evil.example`, and an untrusted `OPTIONS` preflight (`T06`–`T08`, `T24`). |

#### How It Was Fixed
Required `Origin` or `Referer` on all mutating `/api/admin/*` requests, removed `X-Forwarded-Host` from origin trust, validated exact `protocol + host + port`, and rejected untrusted CORS preflights.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Mutating request arrives without `Origin` or `Referer` | Rejected with `403 CSRF_ORIGIN_REQUIRED` |
| 2 | Request arrives with spoofed `X-Forwarded-Host: evil.example` | Ignored; rejected with `403 CSRF_BLOCKED` |
| 3 | Trusted same-origin `OPTIONS` arrives | Exact `Access-Control-Allow-Origin` echoed (never `*`) |

#### Conclusion
**Fix Verified** - Automated tests `T06`, `T07`, `T08`, and `T24` all passed.

### TOTP Replay, Unverified Session Bypass & Missing Rotation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Authentication & Session Weakness |
| Impact | High |
| Affected File | `server/securityStore.ts:980` |
| Test Scenario | Enabled 2FA, created an unverified session, replayed the confirm TOTP code, reused a consumed recovery code, changed password with fresh TOTP, and disabled 2FA (`T10`–`T16`). |

#### How It Was Fixed
Enforced step-based TOTP replay protection, rejected unverified sessions whenever 2FA is active, consumed recovery codes atomically, rotated tokens on password change while revoking old sessions, and revoked all sessions on 2FA disable.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unverified session sent while `twoFactorEnabled === true` | Rejected (`two_factor_required`) |
| 2 | Confirm TOTP replayed inside same 30s window | Rejected (`401`) |
| 3 | Password changed with fresh TOTP | Old token returns `401`; new rotated token returns `200` |
| 4 | 2FA disabled with password + fresh TOTP | All active sessions revoked (`401`) |

#### Conclusion
**Fix Verified** - Automated tests `T10` through `T16` all passed.

### Unsafe Uploads, WAF Probes & Tampered Backups
#### Summary
| Field | Value |
|---|---|
| Issue Type | Malicious Input, Upload & Backup Tampering |
| Impact | High |
| Affected File | `server/mediaValidator.ts:3`, `server/securityStore.ts:1563` |
| Test Scenario | Tested `shell.php.jpg`, null-byte filename, `.exe`, MZ/ELF headers, `<script>` polyglot PNG, SVG data URL, oversized upload, XSS/SQLi/NoSQL/prototype pollution/path traversal probes, backup secret fields, and modified backup JSON (`T17`–`T19`). |

#### How It Was Fixed
Added double-extension and null-byte checks, retained strict magic-byte and WAF payload checks, recursively stripped secret keys from backups before hashing, and enforced SHA-256 verification on read.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious uploads submitted | All rejected (`valid: false`); valid 1x1 PNG accepted |
| 2 | Attack payloads submitted via HTTP | Blocked with `403`; Arabic grocery search passes (`200`) |
| 3 | Secrets passed to backup + file tampered | Secrets absent on disk; tampered backup returns `null` |

#### Conclusion
**Fix Verified** - Automated tests `T17`, `T18`, and `T19` all passed.

### Remaining Limitations & Unexecuted Verification
- **Firestore Emulator**: `java: not found` in this container, so `npm run test:rules` and `tests/firestoreRulesSecurityAudit.test.ts` were **not executed** here.
- **No Git Repository**: No `.git` directory exists in the workspace, so changes could not be isolated into a separate Git branch.
- **Firestore Rules Not Deployed**: Hardened `firestore.rules` edits are local only and have not been deployed to live Firebase. Note that old test fixtures in `tests/firestoreRules.test.ts` (which co-locate plaintext `twoFactorSecretEnc` and `vaultKeyHex`) should be updated before running against the hardened rules.
- **Single-Node Stores**: Rate limiting and session revocation use in-memory adapters with interfaces ready for Redis when scaling to multiple server instances.
- **Dev Dependency Advisories**: Earlier `bun audit` reported 3 moderate transitive advisories inside dev-only packages (`glob`/`minimatch`); 0 runtime vulnerabilities.
