# Emran Mall Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Every collection not explicitly matched is completely inaccessible (`allow read, write: if false`).
2. **Admin-Only Writes**: Only a verified Firebase Auth user whose email matches the bootstrapped store owner email (`ramadanmansor17@gmail.com` with `email_verified == true`) OR whose UID exists in `/admins/{uid}` (with `email_verified == true`) may create, update, or delete settings, categories, products, or flyers.
3. **Public Lock Gate**: Anyone (including unauthenticated customers) can `get` `/settings/store` so the storefront receives live lock/open updates immediately. `list` on `/settings` is forbidden. While `/settings/store` has `isStoreClosed == true`, non-admin clients are blocked from reading (`get` and `list`) `/products`, `/categories`, and `/flyers`.
4. **No Self-Privilege Escalation**: Non-admins cannot read, list, create, update, or delete documents in `/admins/{uid}`.
5. **Strict Schema & Boundaries**: All creates enforce `hasAll` + `hasOnly`; all updates enforce `affectedKeys().hasOnly(...)` + full `isValid*()` validation; every string has a `.size()` limit; every ID matches `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
6. **Temporal & Immutability Integrity**: `updatedAt` must equal `request.time`. Document `id` and `createdAt` cannot change after creation.
7. **Business Contact Note**: `phone` and `address` inside `/settings/store` are intentionally public store branch contact details displayed on the storefront waiting page and footer (not personal user PII).

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Store Unlock**: Anonymous client sends `update /settings/store` with `{ isStoreClosed: false }` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: User with `{ email: "ramadanmansor17@gmail.com", email_verified: false }` sends `update /settings/store` -> `PERMISSION_DENIED`.
3. **Shadow Field Injection on Settings**: Admin sends `update /settings/store` including ghost field `{ isHack: true }` -> `PERMISSION_DENIED`.
4. **Self-Assigned Admin Record**: Random signed-in user sends `create /admins/{uid}` with `{ email: "evil@test.com", role: "admin" }` -> `PERMISSION_DENIED`.
5. **Reading Products While Locked**: Unauthenticated customer sends `list /products` while `/settings/store.isStoreClosed == true` -> `PERMISSION_DENIED`.
6. **Reading Flyers While Locked**: Unauthenticated customer sends `list /flyers` while `/settings/store.isStoreClosed == true` -> `PERMISSION_DENIED`.
7. **Resource Poisoning ID**: Admin sends `create /products/{'a'.repeat(500)}` -> `PERMISSION_DENIED`.
8. **Value Poisoning Price**: Admin sends `update /products/prod-1` with `{ price: -50 }` or `{ price: "free" }` -> `PERMISSION_DENIED`.
9. **Oversized Image Blob**: Admin sends `create /products/prod-bad` with `imageUrl` of length `400000` -> `PERMISSION_DENIED`.
10. **Client-Forged Timestamp**: Admin sends `update /settings/store` with `updatedAt: "2099-01-01T00:00:00Z"` instead of `serverTimestamp()` -> `PERMISSION_DENIED`.
11. **Mutating Immutable Category ID**: Admin sends `update /categories/cat-produce` changing `id` to `"cat-hack"` -> `PERMISSION_DENIED`.
12. **Scraping Settings Collection**: Unauthenticated customer sends `list /settings` -> `PERMISSION_DENIED`.
