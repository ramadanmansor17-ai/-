# Security Summary

**Reviewed Files**: 22  
**Issues Resolved**: 8  

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Client-Side Admin Verification | `src/utils/storage.ts`, `src/components/AdminAuthGate.tsx` | 1 | Previously, admin unlock used client-side hash constants and browser session storage. | High | Fixed | Replaced with server-side `scrypt` password verification, in-memory signed Bearer tokens, temporary lockout after repeated failures, and 15-minute idle auto-logout. |
| Missing Second Factor & Recovery | `server/securityStore.ts`, `server/totp.ts` | 1 | No two-factor verification or structured account recovery flow existed for the admin account. | High | Fixed | Implemented RFC 6238 TOTP 2FA with encrypted secret storage (AES-256-GCM), 8 one-time hashed recovery codes, and owner Google ID-token recovery. |
| Missing Admin API Guard | `server.ts` | 147 | Administrative audit, backup, catalog sync, and media verification endpoints needed strict server-side authorization. | High | Fixed | Enforced `requireAdminSession` Bearer token + client User-Agent verification on every `/api/admin/*` route and same-origin CSRF checks on mutating requests. |
| Missing Request Firewall & Rate Limiting | `server/wafMiddleware.ts` | 1 | API routes lacked layered request inspection and burst throttling. | High | Fixed | Added security headers (HSTS/CSP/COOP/Permissions-Policy), application-level WAF inspection (XSS, injection, prototype pollution, path traversal, scanner blocking), and sliding-window rate limiters. |
| Unverified Image Uploads | `server/mediaValidator.ts`, `src/components/ProductFormModal.tsx`, `src/components/FlyerEditModal.tsx` | 1 | Uploads relied primarily on browser MIME labels rather than inspecting file headers and binary signatures. | High | Fixed | Enforced JPEG/PNG/WebP allowlist, 5 MB cap, extension blocklist, binary magic-byte inspection, and embedded script/executable rejection on both client and server. |
| Client-Trusted Cart & Assistant Pricing | `server/catalogGuard.ts`, `src/components/SmartAssistantWidget.tsx` | 1 | Shopping totals and assistant prompts could receive client-modified prices. | High | Fixed | Added `POST /api/cart/validate` to recompute totals and quantities from authoritative server/Firestore prices, plus anti-spoofing override in `/api/assistant` with security alerts. |
| Firestore Hardening & Audit Trail | `firestore.rules`, `firebase-blueprint.json` | 74 | Needed stricter image URL/query validation and an immutable cloud audit collection. | Medium | Fixed | Restricted image data URLs to safe raster formats, blocked angle brackets in public search queries, added append-only `/securityLogs/{logId}`, linted cleanly, and deployed rules. |
| External Edge WAF & Secret Persistence | `.env.example`, Cloudflare / Hosting Secrets | 1 | Container-local `.security/` files do not survive fresh deployments, and edge-level DDoS protection requires external CDN configuration. | Medium | Needs Follow-Up | Configure `ADMIN_PASSWORD_HASH`, `ADMIN_SESSION_SECRET`, and `GEMINI_API_KEY` in hosting Secrets and optionally enable Cloudflare WAF/DDoS proxy on a custom domain. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Password Storage | `server/securityStore.ts` | Passwords are stored strictly as salted `scrypt` hashes inside gitignored `.security/admin-credentials.json` with zero plaintext logging or client exposure. |
| Session & Idle Security | `server/securityStore.ts`, `src/lib/adminSecurityClient.ts` | Signed HMAC-SHA256 Bearer tokens stay strictly in JavaScript memory, bind to client User-Agent, expire after 15 minutes of inactivity or 8 hours total, and revoke immediately on logout. |
| Backups & Integrity | `server/securityStore.ts`, `server/catalogGuard.ts` | Automated 6-hour backups and manual snapshots include SHA-256 checksums, path confinement on downloads, and automatic pre-restore backups. |
| Database Rules | `firestore.rules` | Strict owner/admin verification on all catalog writes, default-deny safety net, immutable audit log collection, and zero client errors under `npx eslint firestore.rules`. |
| Dependency Hygiene | `package.json`, `bun.lock` | `bun audit` scanned 448 packages with zero reported vulnerabilities. |
| Secret Boundaries | `src/`, `server.ts`, `dist/` | Zero hardcoded passwords, private API keys, or unsafe raw HTML sinks found in client code or compiled bundle. |

## PoC Verification

### Unauthenticated Admin Route & Session Forgery
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Sign-In & Session Check |
| Impact | High |
| Affected File | `server.ts:147` |
| Test Scenario | Sent unauthenticated requests to 6 admin endpoints and a forged Bearer token to `/api/admin/security/overview`, plus mismatched User-Agent replay. |

#### How It Was Fixed
Added `requireAdminSession` verifying HMAC signature, active server session map, expiration, idle timeout, and User-Agent binding on every admin route.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches protected `/api/admin/*` route | Enters `requireAdminSession` |
| 2 | `verifySessionBearerToken` checks signature, session table, and User-Agent hash | Returns `valid: false` |
| 3 | Security event logged and HTTP `401` JSON returned | **Handled Safely** |

#### Conclusion
**Fix Verified** - All 6 unauthenticated admin endpoints, forged tokens, and mismatched-client replays were rejected with HTTP `401`.

### Brute-Force Login & Rate Limiting
#### Summary
| Field | Value |
|---|---|
| Issue Type | Repeated Login Guessing |
| Impact | High |
| Affected File | `server/securityStore.ts:443` |
| Test Scenario | Sent 6 consecutive incorrect passwords from a single client IP, followed by a rapid 15-request burst. |

#### How It Was Fixed
Combined sliding-window rate limiting (429) with per-IP (5 attempts) and global (8 attempts) temporary 15-minute lockouts (423) and alert creation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Attempts 1–4 hit `/api/admin/auth/login` | Rejected with `401` and counter incremented |
| 2 | Attempt 5 crosses `MAX_FAILED_ATTEMPTS` | Account locked for 15 minutes (`423`) and critical alert logged |
| 3 | Rapid burst hits `authLimiter` | Throttled with HTTP `429` |

#### Conclusion
**Fix Verified** - Login attempts returned `401,401,401,401,423,423`, and rapid bursts triggered HTTP `429`.

### Malicious & Polyglot File Uploads
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe File Upload |
| Impact | High |
| Affected File | `server/mediaValidator.ts:73` |
| Test Scenario | Submitted SVG XSS payload, PE (`MZ`) executable disguised as JPEG, PHP polyglot JPEG, `.exe` filename, and a valid 1x1 PNG. |

#### How It Was Fixed
Validated extension blocklist, strict JPEG/PNG/WebP allowlist, 5 MB limit, binary magic-byte header match, and embedded script/executable signatures.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload arrives at `/api/admin/media/verify` or `/api/search/image` | Enters `validateUploadedImagePayload` |
| 2 | Dangerous extension, MIME mismatch, or signature detected | Blocked with HTTP `400` and logged |
| 3 | Valid PNG binary payload inspected | Magic bytes match `image/png` (`200`) |

#### Conclusion
**Fix Verified** - All malicious/disguised files were rejected (`400`) while valid PNG images succeeded (`200`).

### Cart Price Manipulation & Assistant Spoofing
#### Summary
| Field | Value |
|---|---|
| Issue Type | Client-Side Price Tampering |
| Impact | High |
| Affected File | `server/catalogGuard.ts:409` |
| Test Scenario | Submitted `clientPrice: 0.01` for a real catalog product (qty 3, authoritative price `4.50`) to `/api/cart/validate` and `enforceAuthoritativeAssistantCatalog`. |

#### How It Was Fixed
Ignored client prices on totals and AI prompts, recomputing strictly from authoritative server/Firestore product records and raising tampering alerts.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with `clientPrice: 0.01` enters `validateCartOnServer` | Compared against server catalog price `4.50` |
| 2 | Difference exceeds tolerance | Flagged `priceTampered: true` and alert created |
| 3 | Line total computed as `4.50 * 3` | Server returns `serverTotal: 13.5` |

#### Conclusion
**Fix Verified** - Manipulated client prices were ignored, overridden with authoritative server pricing, and logged as alerts.

### Injection, Path Traversal, CSRF & Scanner Probes
#### Summary
| Field | Value |
|---|---|
| Issue Type | Request Injection & Cross-Origin Abuse |
| Impact | High |
| Affected File | `server/wafMiddleware.ts:148` |
| Test Scenario | Tested `<script>`, `UNION SELECT`, `{"$ne":""}`, `{"__proto__":...}`, `/../../.env`, `sqlmap` User-Agent, cross-origin `Origin: https://evil.example`, and backup traversal. |

#### How It Was Fixed
Applied recursive payload inspection, prototype-pollution and operator key blocking, path confinement, scanner User-Agent filtering, and same-origin CSRF checks.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious requests enter `wafInspectMiddleware` or `enforceSameOriginCsrf` | Matched against block rules |
| 2 | Request blocked before route logic | HTTP `403` JSON returned and incident logged |
| 3 | Legitimate strong password containing symbols submitted on login | Password field safely exempted from text regex (`200`) |

#### Conclusion
**Fix Verified** - All injection, traversal, CSRF, and scanner probes were blocked while strong password login worked seamlessly.
