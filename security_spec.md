# NUUR Space Scan & Business Portal Security Specification

## Collections & Access Matrix
- `users/{userId}`
  - Read (`get`): Owner only (`request.auth.uid == userId`).
  - List: Denied (`false`).
  - Create/Update: Owner only, `uid == userId`, optional `accountType in ['client', 'business']`, optional `notificationPreferences` map with strict boolean keys (`orderQuotes`, `orderStatus`, `promoOffers`, `promoRestocks`) and immutable `uid`/`createdAt` on update.
- `users/{userId}/fcm_tokens/{tokenId}`
  - Read (`get`/`list`): Owner only (`request.auth.uid == userId`). Device push tokens are private per user and never readable by other users.
  - Create/Update: Owner only (`request.auth.uid == userId`), `uid == userId`, `tokenId == tokenId` (`^[a-zA-Z0-9_-]+$`), `role in ['client', 'business']`, bounded `token` (10..512 chars), `platform` (`<= 64`), `userAgent` (`<= 300`), and immutable `uid`, `tokenId`, `createdAt` on update.
  - Delete: Owner only (`request.auth.uid == userId`).
- `businesses/{businessId}`
  - Read (`get`/`list`): Signed-in users can inspect active registered stores (`resource.data.status == 'active'`), and owners can always read their own store document (`request.auth.uid == businessId`).
  - Create/Update: Owner only (`businessId == request.auth.uid`, `ownerId == request.auth.uid`), validated required storefront fields and bounded string lengths.
  - Delete: Owner only (`request.auth.uid == businessId`).
- `store_requests/{requestId}`
  - Read (`get`/`list`): Strict dual-party access — either the receiving Business (`resource.data.businessId == request.auth.uid`) or the sending Client (`resource.data.clientUid == request.auth.uid`).
  - Create: Authenticated client only (`request.resource.data.clientUid == request.auth.uid`), requires `consentToSharePhotosAndMeasurements == true`, `status == 'new'`, verified existing parent `businesses/{businessId}`, verified ownership of `scans/{scanId}`, and bounded `photoPreviews` array (`<= 4`).
  - Update: Receiving Business owner only (`resource.data.businessId == request.auth.uid`), restricted via `affectedKeys().hasOnly(['status', 'updatedAt', 'materialPreviews', 'generatedDesignImageUrl', 'quotedPriceNgn', 'businessQuoteNotes', 'quotedAt'])`.
  - Delete: Client sender or receiving Business owner.
- `scans/{scanId}` & `scans/{scanId}/photos/{photoId}` & `quotation_requests/{requestId}`
  - Strictly owner-isolated (`customerId == request.auth.uid`), enforcing `consentToSharePhotosAndMeasurements == true` on quotation submissions.

## Data Invariants & Adversarial ("Dirty Dozen") Payloads
1. Cross-user FCM token read (`get`/`list` `users/other_uid/fcm_tokens`) -> `PERMISSION_DENIED`.
2. Spoofed `uid` inside `users/cust_1/fcm_tokens/tok_1` (`uid: "cust_2"`) -> `PERMISSION_DENIED`.
3. Oversized or ghost field on `fcm_tokens` write (`extraField: true` or `token.size() > 512`) -> `PERMISSION_DENIED`.
4. Invalid `role` on `fcm_tokens` write (`role: "admin"`) -> `PERMISSION_DENIED`.
5. Unauthenticated read/write on any collection -> `PERMISSION_DENIED`.
6. Listing `users` directory -> `PERMISSION_DENIED`.
7. Creating `store_requests` without `consentToSharePhotosAndMeasurements: true` -> `PERMISSION_DENIED`.
8. Creating `store_requests` with pre-populated `quotedPriceNgn` -> `PERMISSION_DENIED`.
9. Client updating `store_requests` quote fields -> `PERMISSION_DENIED`.
10. Business updating immutable `clientUid` or `scanId` on `store_requests` -> `PERMISSION_DENIED`.
11. Accessing another customer's `scans` or `scans/photos` -> `PERMISSION_DENIED`.
12. Mutating `createdAt` or `tokenId` on `fcm_tokens` update -> `PERMISSION_DENIED`.
