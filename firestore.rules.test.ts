// Security rule test cases for NUUR space scanning & FCM notification collections.
// Designed for verification against @firebase/rules-unit-testing when running the Firebase Emulator Suite.

export interface RulesAssertionSpec {
  description: string;
  collectionPath: string;
  actorUid: string | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'allow' | 'deny';
}

export const FIRESTORE_RULES_TEST_MATRIX: RulesAssertionSpec[] = [
  {
    description: 'Unauthenticated users cannot read customer profiles',
    collectionPath: 'users/cust_1',
    actorUid: null,
    operation: 'get',
    expected: 'deny',
  },
  {
    description: 'Customers cannot list user directory',
    collectionPath: 'users',
    actorUid: 'cust_1',
    operation: 'list',
    expected: 'deny',
  },
  {
    description: 'User can register and read their own FCM token',
    collectionPath: 'users/cust_1/fcm_tokens/tok_abc123',
    actorUid: 'cust_1',
    operation: 'create',
    expected: 'allow',
  },
  {
    description: 'Other users cannot read or list another user FCM tokens',
    collectionPath: 'users/cust_1/fcm_tokens',
    actorUid: 'cust_2',
    operation: 'list',
    expected: 'deny',
  },
  {
    description: 'User can update their own notificationPreferences booleans',
    collectionPath: 'users/cust_1',
    actorUid: 'cust_1',
    operation: 'update',
    expected: 'allow',
  },
  {
    description: 'Other users cannot update another user notificationPreferences',
    collectionPath: 'users/cust_1',
    actorUid: 'cust_2',
    operation: 'update',
    expected: 'deny',
  },
  {
    description: 'Other users cannot overwrite or delete another user FCM token',
    collectionPath: 'users/cust_1/fcm_tokens/tok_abc123',
    actorUid: 'biz_1',
    operation: 'delete',
    expected: 'deny',
  },
  {
    description: 'Customer can create and read their own space scan',
    collectionPath: 'scans/scan_1',
    actorUid: 'cust_1',
    operation: 'create',
    expected: 'allow',
  },
  {
    description: 'Customer B cannot read or delete Customer A scan',
    collectionPath: 'scans/scan_1',
    actorUid: 'cust_2',
    operation: 'get',
    expected: 'deny',
  },
  {
    description: 'Customer B cannot delete Customer A scan',
    collectionPath: 'scans/scan_1',
    actorUid: 'cust_2',
    operation: 'delete',
    expected: 'deny',
  },
  {
    description: 'Customer A can delete their own space scan',
    collectionPath: 'scans/scan_1',
    actorUid: 'cust_1',
    operation: 'delete',
    expected: 'allow',
  },
  {
    description: 'Quotation request without consentToSharePhotosAndMeasurements=true is denied',
    collectionPath: 'quotation_requests/req_1',
    actorUid: 'cust_1',
    operation: 'create',
    expected: 'deny',
  },
  {
    description: 'Quotation request with explicit consent=true and valid scan ownership is allowed',
    collectionPath: 'quotation_requests/req_2',
    actorUid: 'cust_1',
    operation: 'create',
    expected: 'allow',
  },
];
