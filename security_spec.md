# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: A `UserProfile` at `/users/{userId}` contains PII (`email`, `displayName`) and is readable/writable ONLY by `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true`). Collection listing on `/users` is denied.
2. **Parent Existence & Relational Integrity**: A `Receipt` at `/users/{userId}/receipts/{receiptId}` cannot be created unless the parent `/users/{userId}` document exists, `userId == request.auth.uid`, and `incoming().ownerId == request.auth.uid`.
3. **Immutable Ownership & Creation Time**: On any update to `UserProfile` or `Receipt`, `uid`/`ownerId` and `createdAt` are strictly immutable.
4. **Server Timestamp Enforcement**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
5. **Bounded Volumetric & Schema Constraints**: Every string has strict `.size()` bounds, `date` matches `^\d{4}-\d{2}-\d{2}$`, `category`, `status`, and `ocrConfidence` match closed allowlists, and no shadow/ghost fields are allowed (`keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: Request with `auth == null` attempting to read or create `/users/u1/receipts/r1`.
2. **Unverified Email Spoofing**: Authenticated user with `email_verified == false` attempting to create a receipt.
3. **Cross-Tenant Ownership Spoof**: User `u2` attempting to create `/users/u1/receipts/r1` or setting `ownerId: "u2"` inside `/users/u1/receipts/r1`.
4. **Cross-Tenant List Scraping**: User `u2` attempting to list `/users/u1/receipts` or list `/users`.
5. **Orphaned Receipt Creation**: User `u1` attempting to create `/users/u1/receipts/r1` when parent `/users/u1` does not exist.
6. **Path ID Poisoning**: Document ID containing invalid characters or >128 chars (e.g. `../admin` or 200-char string).
7. **Shadow / Ghost Field Injection**: Creating or updating a receipt with an unexpected field such as `isAdminApproved: true`.
8. **Client-Forged Timestamp**: Passing a past or future `Date` for `createdAt` or `updatedAt` instead of `request.time`.
9. **Immutable Field Tampering**: Updating `ownerId` or `createdAt` on an existing receipt.
10. **Negative or Out-of-Bounds Financial Value**: Setting `amount: -500` or `deductiblePercent: 150`.
11. **Invalid Category or Date Format**: Setting `category: "FakeCategory"` or `date: "12/31/2026"`.
12. **Denial-of-Wallet Payload Bloat**: Injecting a 10KB string into `vendor`, `notes`, or `lineItemsSummary`.
