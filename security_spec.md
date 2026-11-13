# NUUR Space Scan & Business Portal Security Specification

## Collections & Access Matrix
- `users/{userId}`
  - Read (`get`): Owner only (`request.auth.uid == userId`).
  - List: Denied (`false`).
  - Create/Update: Owner only, `uid == userId`, optional `accountType in ['client', 'business']`.
- `businesses/{businessId}`
  - Read (`get`/`list`): Signed-in users can inspect active registered stores (`resource.data.status == 'active'`), and owners can always read their own store document (`request.auth.uid == businessId`).
  - Create/Update: Owner only (`businessId == request.auth.uid`, `ownerId == request.auth.uid`), validated required storefront fields and bounded string lengths.
  - Delete: Owner only (`request.auth.uid == businessId`).
- `store_requests/{requestId}`
  - Read (`get`/`list`): Strict dual-party access — either the receiving Business (`resource.data.businessId == request.auth.uid`) or the sending Client (`resource.data.clientUid == request.auth.uid`).
  - Create: Authenticated client only (`request.resource.data.clientUid == request.auth.uid`), requires `consentToSharePhotosAndMeasurements == true`, `status == 'new'`, verified existing parent `businesses/{businessId}`, verified ownership of `scans/{scanId}`, and bounded `photoPreviews` array (`<= 4`).
  - Update: Receiving Business owner only (`resource.data.businessId == request.auth.uid`), restricted via `affectedKeys().hasOnly(['status', 'updatedAt'])`.
  - Delete: Client sender or receiving Business owner.
- `scans/{scanId}` & `scans/{scanId}/photos/{photoId}` & `quotation_requests/{requestId}`
  - Strictly owner-isolated (`customerId == request.auth.uid`), enforcing `consentToSharePhotosAndMeasurements == true` on quotation submissions.
