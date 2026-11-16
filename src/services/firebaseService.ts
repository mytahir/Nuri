import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  getDocs,
  deleteDoc,
  collection,
  query,
  where,
  writeBatch,
  onSnapshot,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  AccountType,
  BusinessCategory,
  CapturedScanPhoto,
  CustomerDecision,
  FcmTokenRecord,
  NotificationPreferences,
  PaymentMethod,
  PaymentStatus,
  RegisteredBusiness,
  SpaceScanRecord,
  StoreClientRequest,
  StoreRating,
  StoreRequestStatus,
  UserProfileOrderSummary,
} from '../types/spaceScan';

export const firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{ providerId: string; email: string | null }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  const serialized = JSON.stringify(errInfo);
  console.error('Firestore Error:', serialized);
  throw new Error(serialized);
}

let bootTested = false;
export async function verifyFirestoreConnection(): Promise<boolean> {
  if (bootTested) return true;
  bootTested = true;
  try {
    await getDocFromServer(doc(db, 'scans', '__health_ping__'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore client appears offline. Check configuration or network.');
      return false;
    }
    return true;
  }
}

export function subscribeAuthState(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      try {
        await upsertCustomerProfile(user);
      } catch (err) {
        console.warn('Could not sync customer profile:', err);
      }
    }
    callback(user);
  });
}

export async function signInCustomerWithGoogle(accountType: AccountType = 'client'): Promise<User> {
  googleProvider.setCustomParameters({ prompt: 'select_account' });
  try {
    const res = await signInWithPopup(auth, googleProvider);
    await upsertCustomerProfile(res.user, accountType);
    return res.user;
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    const msg = err instanceof Error ? err.message : String(err);

    if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      const domainError = new Error(
        `AUTH_UNAUTHORIZED_DOMAIN: "${host}" is not yet in Firebase Authorized Domains for project "${FIREBASE_PROJECT_ID}".`
      );
      domainError.name = 'UnauthorizedDomainError';
      throw domainError;
    }

    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Google Sign-In popup was blocked by your browser. Please allow popups for this site and try again.'
      );
    }

    throw err;
  }
}

export async function signOutCustomer(): Promise<void> {
  await signOut(auth);
}

async function upsertCustomerProfile(user: User, preferredAccountType?: AccountType): Promise<void> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const now = new Date().toISOString();

  const displayName = user.displayName ? user.displayName.slice(0, 120) : null;
  const photoURL = user.photoURL ? user.photoURL.slice(0, 1000) : null;
  const email = (user.email || `${user.uid}@nuur.customer`).slice(0, 320);

  try {
    const existing = await getDoc(userRef);
    const existingData = existing.exists() ? existing.data() : null;
    const createdAt =
      existingData && typeof existingData.createdAt === 'string'
        ? (existingData.createdAt as string)
        : now;
    const accountType: AccountType =
      preferredAccountType ||
      (existingData?.accountType === 'business' || existingData?.accountType === 'client'
        ? (existingData.accountType as AccountType)
        : 'client');

    const existingPrefs = existingData?.notificationPreferences as NotificationPreferences | undefined;
    const existingCustomPhoto =
      typeof existingData?.customPhotoDataUrl === 'string' && existingData.customPhotoDataUrl.length > 0
        ? existingData.customPhotoDataUrl.slice(0, 80000)
        : null;
    const existingRecentOrders = Array.isArray(existingData?.recentOrders)
      ? (existingData.recentOrders as UserProfileOrderSummary[]).slice(0, 10)
      : null;

    await setDoc(userRef, {
      uid: user.uid,
      email,
      displayName,
      photoURL,
      ...(existingCustomPhoto ? { customPhotoDataUrl: existingCustomPhoto } : {}),
      accountType,
      ...(existingPrefs ? { notificationPreferences: existingPrefs } : {}),
      ...(existingRecentOrders ? { recentOrders: existingRecentOrders } : {}),
      createdAt,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface UserProfilePhotoState {
  photoUrl: string | null;
  hasCustomPhoto: boolean;
  googlePhotoUrl: string | null;
}

export async function getUserProfilePhotoState(
  uid: string,
  fallbackGooglePhotoUrl?: string | null
): Promise<UserProfilePhotoState> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.data();
    const customPhoto =
      typeof data?.customPhotoDataUrl === 'string' && data.customPhotoDataUrl.length > 0
        ? data.customPhotoDataUrl
        : null;
    const storedGooglePhoto =
      typeof data?.photoURL === 'string' && data.photoURL.length > 0
        ? data.photoURL
        : fallbackGooglePhotoUrl || null;
    return {
      photoUrl: customPhoto || storedGooglePhoto || null,
      hasCustomPhoto: Boolean(customPhoto),
      googlePhotoUrl: storedGooglePhoto || null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function compressProfileAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, etc.).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = objectUrl;
    });

    const targetSize = 192;
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas image processing is unavailable.');

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const side = Math.min(srcW, srcH);
    const sx = Math.max(0, Math.floor((srcW - side) / 2));
    const sy = Math.max(0, Math.floor((srcH - side) / 2));

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    if (dataUrl.length > 75000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.68);
    }
    if (dataUrl.length > 79000) {
      throw new Error('Image is still too large after compression. Please choose a smaller photo.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function saveUserCustomPhoto(
  user: User,
  customDataUrl: string | null
): Promise<UserProfilePhotoState> {
  const path = `users/${user.uid}`;
  const now = new Date().toISOString();
  const sanitized = customDataUrl ? customDataUrl.slice(0, 80000) : null;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await upsertCustomerProfile(user);
    }
    await updateDoc(userRef, {
      customPhotoDataUrl: sanitized,
      updatedAt: now,
    });
    const googlePhoto = user.photoURL || (snap.data()?.photoURL as string | undefined) || null;
    return {
      photoUrl: sanitized || googlePhoto || null,
      hasCustomPhoto: Boolean(sanitized),
      googlePhotoUrl: googlePhoto,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  orderQuotes: true,
  orderStatus: true,
  promoOffers: true,
  promoRestocks: false,
};

export function normalizeNotificationPreferences(
  raw?: Partial<NotificationPreferences> | null
): NotificationPreferences {
  return {
    orderQuotes:
      typeof raw?.orderQuotes === 'boolean'
        ? raw.orderQuotes
        : DEFAULT_NOTIFICATION_PREFERENCES.orderQuotes,
    orderStatus:
      typeof raw?.orderStatus === 'boolean'
        ? raw.orderStatus
        : DEFAULT_NOTIFICATION_PREFERENCES.orderStatus,
    promoOffers:
      typeof raw?.promoOffers === 'boolean'
        ? raw.promoOffers
        : DEFAULT_NOTIFICATION_PREFERENCES.promoOffers,
    promoRestocks:
      typeof raw?.promoRestocks === 'boolean'
        ? raw.promoRestocks
        : DEFAULT_NOTIFICATION_PREFERENCES.promoRestocks,
    ...(typeof raw?.updatedAt === 'string' ? { updatedAt: raw.updatedAt.slice(0, 64) } : {}),
  };
}

export async function getUserNotificationPreferences(
  uid: string
): Promise<NotificationPreferences> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const prefs = snap.data()?.notificationPreferences as Partial<NotificationPreferences> | undefined;
    return normalizeNotificationPreferences(prefs);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserNotificationPreferences(
  user: User,
  prefs: NotificationPreferences
): Promise<NotificationPreferences> {
  const path = `users/${user.uid}`;
  const now = new Date().toISOString();
  const normalized: NotificationPreferences = {
    orderQuotes: Boolean(prefs.orderQuotes),
    orderStatus: Boolean(prefs.orderStatus),
    promoOffers: Boolean(prefs.promoOffers),
    promoRestocks: Boolean(prefs.promoRestocks),
    updatedAt: now,
  };
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await upsertCustomerProfile(user);
    }
    await updateDoc(userRef, {
      notificationPreferences: normalized,
      updatedAt: now,
    });
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getUserAccountType(uid: string): Promise<AccountType> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const val = snap.data()?.accountType;
    return val === 'business' ? 'business' : 'client';
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function buildUserProfileOrderSummary(req: StoreClientRequest): UserProfileOrderSummary {
  return {
    orderId: req.requestId.slice(0, 128),
    ...(req.businessId ? { businessId: req.businessId.slice(0, 128) } : {}),
    businessName: (req.businessName || 'Registered Store').slice(0, 120),
    roomType: (req.roomType || 'Room').slice(0, 64),
    ...(req.selectedProductLine
      ? { selectedProductLine: req.selectedProductLine.slice(0, 120) }
      : {}),
    status: req.status,
    quotedPriceNgn:
      typeof req.quotedPriceNgn === 'number' && Number.isFinite(req.quotedPriceNgn)
        ? Math.max(0, Math.min(1000000000, Math.round(req.quotedPriceNgn)))
        : null,
    paymentReference: req.paymentReference ? req.paymentReference.slice(0, 64) : null,
    createdAt: (req.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: (req.updatedAt || req.createdAt || new Date().toISOString()).slice(0, 64),
  };
}

export async function getUserProfileRecentOrders(
  uid: string
): Promise<UserProfileOrderSummary[]> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return [];
    const raw = snap.data()?.recentOrders;
    if (!Array.isArray(raw)) return [];
    return (raw as UserProfileOrderSummary[])
      .filter((item) => item && typeof item.orderId === 'string' && typeof item.businessName === 'string')
      .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))
      .slice(0, 10);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function syncUserProfileRecentOrders(
  user: User,
  requests: StoreClientRequest[]
): Promise<UserProfileOrderSummary[]> {
  const path = `users/${user.uid}`;
  const summaries = [...requests]
    .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''))
    .slice(0, 10)
    .map(buildUserProfileOrderSummary);

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await upsertCustomerProfile(user);
    }
    const existingRaw = Array.isArray(snap.data()?.recentOrders)
      ? (snap.data()?.recentOrders as UserProfileOrderSummary[])
      : [];
    const isSame =
      existingRaw.length === summaries.length &&
      existingRaw.every(
        (cur, i) =>
          cur.orderId === summaries[i].orderId &&
          cur.status === summaries[i].status &&
          cur.updatedAt === summaries[i].updatedAt &&
          (cur.quotedPriceNgn ?? null) === (summaries[i].quotedPriceNgn ?? null) &&
          (cur.paymentReference ?? null) === (summaries[i].paymentReference ?? null)
      );
    if (!isSame) {
      await updateDoc(userRef, {
        recentOrders: summaries,
        updatedAt: new Date().toISOString(),
      });
    }
    return summaries;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getMyBusinessProfile(uid: string): Promise<RegisteredBusiness | null> {
  const path = `businesses/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'businesses', uid));
    if (!snap.exists()) return null;
    return snap.data() as RegisteredBusiness;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveBusinessProfile(
  user: User,
  input: {
    businessName: string;
    category: BusinessCategory;
    city: string;
    contactEmail: string;
    phone?: string;
    description?: string;
  }
): Promise<RegisteredBusiness> {
  const path = `businesses/${user.uid}`;
  const now = new Date().toISOString();

  try {
    const existing = await getDoc(doc(db, 'businesses', user.uid));
    const createdAt =
      existing.exists() && typeof existing.data()?.createdAt === 'string'
        ? (existing.data().createdAt as string)
        : now;

    const payload: RegisteredBusiness = {
      businessId: user.uid,
      ownerId: user.uid,
      businessName: input.businessName.trim().slice(0, 120),
      category: input.category,
      city: input.city.trim().slice(0, 80),
      contactEmail: (input.contactEmail.trim() || user.email || `${user.uid}@nuur.business`).slice(0, 320),
      phone: (input.phone || '').trim().slice(0, 40),
      description: (input.description || '').trim().slice(0, 600),
      status: 'active',
      createdAt,
      updatedAt: now,
    };

    await setDoc(doc(db, 'businesses', user.uid), payload);
    await upsertCustomerProfile(user, 'business');
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listRegisteredBusinesses(): Promise<RegisteredBusiness[]> {
  const path = 'businesses';
  try {
    const q = query(collection(db, 'businesses'), where('status', '==', 'active'));
    const snap = await getDocs(q);
    const businesses = snap.docs.map((d) => d.data() as RegisteredBusiness);

    const ratingsByBiz = new Map<string, StoreRating[]>();
    try {
      const ratingsSnap = await getDocs(collection(db, 'store_ratings'));
      ratingsSnap.docs.forEach((docSnap) => {
        const r = docSnap.data() as StoreRating;
        if (!r?.businessId || typeof r.rating !== 'number') return;
        const arr = ratingsByBiz.get(r.businessId) || [];
        arr.push(r);
        ratingsByBiz.set(r.businessId, arr);
      });
    } catch {
      // keep store listing resilient if ratings query fails temporarily
    }

    return businesses
      .map((biz) => {
        const list = (ratingsByBiz.get(biz.businessId) || []).sort((a, b) =>
          (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
        );
        const ratingCount = list.length;
        const averageRating =
          ratingCount > 0
            ? Math.round((list.reduce((sum, item) => sum + item.rating, 0) / ratingCount) * 10) / 10
            : 0;
        return {
          ...biz,
          averageRating,
          ratingCount,
          recentReviews: list.slice(0, 3),
        };
      })
      .sort((a, b) => {
        const scoreDiff = (b.averageRating || 0) - (a.averageRating || 0);
        if (scoreDiff !== 0) return scoreDiff;
        const countDiff = (b.ratingCount || 0) - (a.ratingCount || 0);
        if (countDiff !== 0) return countDiff;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getMyRatingsMap(
  customerUid: string
): Promise<Record<string, StoreRating>> {
  const path = 'store_ratings';
  try {
    const q = query(collection(db, 'store_ratings'), where('customerUid', '==', customerUid));
    const snap = await getDocs(q);
    const out: Record<string, StoreRating> = {};
    snap.docs.forEach((d) => {
      const data = d.data() as StoreRating;
      if (data?.businessId) out[data.businessId] = data;
    });
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function submitStoreRating(params: {
  user: User;
  businessId: string;
  rating: number;
  review?: string;
  requestId?: string;
}): Promise<StoreRating> {
  const cleanBusinessId = params.businessId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ratingId = `${cleanBusinessId}_${params.user.uid}`.slice(0, 128);
  const path = `store_ratings/${ratingId}`;
  const now = new Date().toISOString();
  const boundedRating = Math.min(5, Math.max(1, Math.round(params.rating)));
  const cleanReview = (params.review || '').trim().slice(0, 500);
  const cleanName = (
    params.user.displayName ||
    params.user.email?.split('@')[0] ||
    'noor-smart Customer'
  ).slice(0, 120);

  try {
    const ref = doc(db, 'store_ratings', ratingId);
    const existing = await getDoc(ref);
    const createdAt =
      existing.exists() && typeof existing.data()?.createdAt === 'string'
        ? (existing.data().createdAt as string)
        : now;

    const payload: StoreRating = {
      ratingId,
      businessId: cleanBusinessId,
      customerUid: params.user.uid,
      customerName: cleanName,
      rating: boundedRating,
      ...(cleanReview ? { review: cleanReview } : {}),
      ...(params.requestId ? { requestId: params.requestId.slice(0, 128) } : {}),
      createdAt,
      updatedAt: now,
    };

    await setDoc(ref, payload);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nuur:businesses-updated'));
    }
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeMyStoreRequests(
  businessId: string,
  onChange: (requests: StoreClientRequest[]) => void
): () => void {
  const path = 'store_requests';
  const q = query(collection(db, 'store_requests'), where('businessId', '==', businessId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as StoreClientRequest)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onChange(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeMyCustomerRequests(
  customerUid: string,
  onChange: (requests: StoreClientRequest[]) => void
): () => void {
  const path = 'store_requests';
  const q = query(collection(db, 'store_requests'), where('clientUid', '==', customerUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as StoreClientRequest)
        .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
      onChange(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateStoreRequestStatus(
  requestId: string,
  status: StoreRequestStatus
): Promise<void> {
  const path = `store_requests/${requestId}`;
  try {
    await updateDoc(doc(db, 'store_requests', requestId), {
      status,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function submitCustomerOrderResponse(params: {
  requestId: string;
  decision: CustomerDecision;
  customerReply?: string;
  paymentMethod?: PaymentMethod;
  paymentAmountNgn?: number;
  startPayment?: boolean;
}): Promise<{ paymentReference: string | null; status: StoreRequestStatus }> {
  const path = `store_requests/${params.requestId}`;
  const now = new Date().toISOString();
  const reply = (params.customerReply || '').trim().slice(0, 1000);
  const startPayment = Boolean(params.startPayment);
  const paymentReference = startPayment
    ? `NOOR-${params.requestId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase()}`
    : null;
  const nextStatus: StoreRequestStatus = startPayment
    ? 'payment_started'
    : params.decision === 'accepted'
      ? 'accepted'
      : 'quoted';

  try {
    const updates: Record<string, unknown> = {
      status: nextStatus,
      customerDecision: params.decision,
      customerReply: reply || null,
      customerRespondedAt: now,
      updatedAt: now,
    };

    if (startPayment) {
      updates.paymentStatus = 'pending_payment';
      updates.paymentMethod = params.paymentMethod || 'bank_transfer';
      updates.paymentReference = paymentReference;
      updates.paymentStartedAt = now;
      if (typeof params.paymentAmountNgn === 'number' && Number.isFinite(params.paymentAmountNgn)) {
        updates.paymentAmountNgn = Math.max(
          0,
          Math.min(1000000000, Math.round(params.paymentAmountNgn))
        );
      }
    }

    await updateDoc(doc(db, 'store_requests', params.requestId), updates);
    return { paymentReference, status: nextStatus };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markCustomerPaymentProofSubmitted(
  requestId: string,
  note?: string
): Promise<void> {
  const path = `store_requests/${requestId}`;
  const now = new Date().toISOString();
  const cleanNote = (note || '').trim().slice(0, 1000);
  try {
    const updates: Record<string, unknown> = {
      status: 'payment_started',
      paymentStatus: 'proof_submitted' as PaymentStatus,
      updatedAt: now,
    };
    if (cleanNote) {
      updates.customerReply = cleanNote;
      updates.customerRespondedAt = now;
    }
    await updateDoc(doc(db, 'store_requests', requestId), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function confirmBusinessPaymentReceived(requestId: string): Promise<void> {
  const path = `store_requests/${requestId}`;
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'store_requests', requestId), {
      status: 'paid',
      paymentStatus: 'paid',
      paidAt: now,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function shrinkDesignImageForStorage(dataUrl: string): Promise<string> {
  if (dataUrl.length <= 300000) return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load error'));
      el.src = dataUrl;
    });
    const maxW = 720;
    const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(120, Math.round(img.naturalWidth * scale));
    c.height = Math.max(90, Math.round(img.naturalHeight * scale));
    const ctx = c.getContext('2d');
    if (!ctx) return dataUrl.slice(0, 300000);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.68);
  } catch {
    return dataUrl.slice(0, 300000);
  }
}

export async function sendBusinessDesignQuote(params: {
  requestId: string;
  materials: Array<{ label: string; dataUrl: string }>;
  generatedDesignImageUrl: string;
  quotedPriceNgn: number;
  businessQuoteNotes: string;
}): Promise<void> {
  const path = `store_requests/${params.requestId}`;
  const now = new Date().toISOString();
  try {
    const materialPreviews = await Promise.all(
      params.materials.slice(0, 4).map(async (m) => ({
        label: m.label.trim().slice(0, 60) || 'Gallery Item',
        dataUrl: await shrinkThumbnailForNotification(m.dataUrl),
      }))
    );
    const compressedDesign = await shrinkDesignImageForStorage(params.generatedDesignImageUrl);
    const boundedNgn = Math.max(0, Math.min(1000000000, Math.round(params.quotedPriceNgn)));

    await updateDoc(doc(db, 'store_requests', params.requestId), {
      status: 'quoted',
      materialPreviews,
      generatedDesignImageUrl: compressedDesign,
      quotedPriceNgn: boundedNgn,
      businessQuoteNotes: params.businessQuoteNotes.trim().slice(0, 1000),
      quotedAt: now,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function shrinkThumbnailForNotification(dataUrl: string): Promise<string> {
  if (dataUrl.length <= 75000) return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load error'));
      el.src = dataUrl;
    });
    const maxW = 480;
    const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(80, Math.round(img.naturalWidth * scale));
    c.height = Math.max(60, Math.round(img.naturalHeight * scale));
    const ctx = c.getContext('2d');
    if (!ctx) return dataUrl.slice(0, 75000);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.65);
  } catch {
    return dataUrl;
  }
}

export async function saveCustomerScan(
  user: User,
  scan: SpaceScanRecord,
  photos: CapturedScanPhoto[]
): Promise<SpaceScanRecord> {
  const now = new Date().toISOString();
  const payload: SpaceScanRecord = {
    ...scan,
    customerId: user.uid,
    photoCount: photos.length,
    updatedAt: now,
    createdAt: scan.createdAt || now,
  };

  const scanPath = `scans/${payload.scanId}`;
  try {
    await setDoc(doc(db, 'scans', payload.scanId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, scanPath);
  }

  const photosColRef = collection(db, 'scans', payload.scanId, 'photos');
  try {
    const existingSnap = await getDocs(query(photosColRef, where('customerId', '==', user.uid)));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const desiredIds = new Set(photos.map((p) => p.photoId));
    const batch = writeBatch(db);
    let hasOps = false;

    existingSnap.docs.forEach((d) => {
      if (!desiredIds.has(d.id)) {
        batch.delete(d.ref);
        hasOps = true;
      }
    });

    photos.forEach((p) => {
      if (!existingIds.has(p.photoId)) {
        const pRef = doc(db, 'scans', payload.scanId, 'photos', p.photoId);
        batch.set(pRef, {
          ...p,
          scanId: payload.scanId,
          customerId: user.uid,
        });
        hasOps = true;
      }
    });

    if (hasOps) {
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${scanPath}/photos`);
  }

  return payload;
}

export async function listCustomerScans(customerId: string): Promise<SpaceScanRecord[]> {
  const path = 'scans';
  try {
    const q = query(collection(db, 'scans'), where('customerId', '==', customerId));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as SpaceScanRecord);
    return items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadScanPhotos(scanId: string): Promise<CapturedScanPhoto[]> {
  const path = `scans/${scanId}/photos`;
  try {
    const uid = auth.currentUser?.uid;
    if (!uid) return [];
    const q = query(collection(db, 'scans', scanId, 'photos'), where('customerId', '==', uid));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as CapturedScanPhoto);
    return list.sort((a, b) => (a.capturedAt || '').localeCompare(b.capturedAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteCustomerScan(scanId: string): Promise<void> {
  const scanPath = `scans/${scanId}`;
  try {
    const uid = auth.currentUser?.uid;
    if (uid) {
      const q = query(collection(db, 'scans', scanId, 'photos'), where('customerId', '==', uid));
      const photosSnap = await getDocs(q);
      if (!photosSnap.empty) {
        const batch = writeBatch(db);
        photosSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'scans', scanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, scanPath);
  }
}

export async function submitQuotationRequest(params: {
  user: User;
  scan: SpaceScanRecord;
  selectedProductLine: string;
  notes: string;
  selectedBusiness?: RegisteredBusiness | null;
  photos?: CapturedScanPhoto[];
}): Promise<string> {
  if (!params.scan.vendorShareConsent) {
    throw new Error('Explicit customer consent is required before sharing scan photographs or measurements with stores.');
  }

  const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();

  try {
    await setDoc(doc(db, 'quotation_requests', requestId), {
      requestId,
      customerId: params.user.uid,
      scanId: params.scan.scanId,
      roomType: params.scan.roomType.slice(0, 64),
      selectedProductLine: params.selectedProductLine.slice(0, 120),
      businessId: params.selectedBusiness?.businessId || null,
      businessName: params.selectedBusiness?.businessName
        ? params.selectedBusiness.businessName.slice(0, 120)
        : null,
      consentToSharePhotosAndMeasurements: true,
      notes: params.notes.slice(0, 1000),
      createdAt: now,
    });

    if (params.selectedBusiness) {
      const previewSource = (params.photos || []).slice(0, 4);
      const photoPreviews = await Promise.all(
        previewSource.map(async (p) => ({
          areaLabel: p.areaLabel.slice(0, 64),
          dataUrl: await shrinkThumbnailForNotification(p.dataUrl),
        }))
      );

      const storeReq: StoreClientRequest = {
        requestId,
        businessId: params.selectedBusiness.businessId,
        businessName: params.selectedBusiness.businessName,
        clientUid: params.user.uid,
        clientName: (params.user.displayName || params.user.email || 'noor-smart Customer').slice(0, 120),
        clientEmail: (params.user.email || `${params.user.uid}@noor.customer`).slice(0, 320),
        scanId: params.scan.scanId,
        roomType: params.scan.roomType,
        selectedProductLine: params.selectedProductLine.slice(0, 120),
        lengthM: params.scan.measurements.lengthM,
        widthM: params.scan.measurements.widthM,
        ceilingHeightM: params.scan.measurements.ceilingHeightM,
        floorAreaSqM: params.scan.measurements.floorAreaSqM,
        confidencePercent: params.scan.measurements.confidencePercent,
        photoPreviews,
        notes: params.notes.slice(0, 1000),
        consentToSharePhotosAndMeasurements: true,
        status: 'new',
        createdAt: now,
        updatedAt: now,
      };

      await setDoc(doc(db, 'store_requests', requestId), storeReq);

      try {
        const existingOrders = await getUserProfileRecentOrders(params.user.uid);
        const merged = [
          buildUserProfileOrderSummary(storeReq),
          ...existingOrders.filter((o) => o.orderId !== storeReq.requestId),
        ].slice(0, 10);
        const userRef = doc(db, 'users', params.user.uid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          await upsertCustomerProfile(params.user);
        }
        await updateDoc(userRef, {
          recentOrders: merged,
          updatedAt: now,
        });
      } catch {
        // non-fatal if profile sync trails behind primary request write
      }
    }

    await setDoc(
      doc(db, 'scans', params.scan.scanId),
      {
        ...params.scan,
        vendorShareConsent: true,
        quotationRequestedAt: now,
        selectedSpaceOption: params.selectedProductLine.slice(0, 120),
        updatedAt: now,
      },
      { merge: true }
    );
    return requestId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `store_requests/${requestId}`);
  }
}

export function buildFcmTokenId(token: string): string {
  let hash1 = 2166136261;
  let hash2 = 5381;
  for (let i = 0; i < token.length; i++) {
    const ch = token.charCodeAt(i);
    hash1 = Math.imul(hash1 ^ ch, 16777619);
    hash2 = ((hash2 << 5) + hash2 + ch) | 0;
  }
  const h1 = (hash1 >>> 0).toString(36);
  const h2 = (hash2 >>> 0).toString(36);
  return `tok_${h1}_${h2}`.slice(0, 64);
}

export async function saveUserFcmToken(
  user: User,
  token: string,
  role: AccountType
): Promise<FcmTokenRecord> {
  const tokenId = buildFcmTokenId(token);
  const path = `users/${user.uid}/fcm_tokens/${tokenId}`;
  const ref = doc(db, 'users', user.uid, 'fcm_tokens', tokenId);
  const now = new Date().toISOString();
  const platform =
    typeof navigator !== 'undefined' ? (navigator.platform || 'web').slice(0, 64) : 'web';
  const userAgent =
    typeof navigator !== 'undefined' ? (navigator.userAgent || '').slice(0, 300) : '';

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        token: token.slice(0, 512),
        role,
        platform,
        userAgent,
        updatedAt: now,
      });
      const prev = existing.data() as FcmTokenRecord;
      return {
        ...prev,
        token: token.slice(0, 512),
        role,
        platform,
        userAgent,
        updatedAt: now,
      };
    }

    const record: FcmTokenRecord = {
      tokenId,
      uid: user.uid,
      token: token.slice(0, 512),
      role,
      platform,
      userAgent,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(ref, record);
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteUserFcmToken(user: User, token: string): Promise<void> {
  const tokenId = buildFcmTokenId(token);
  const path = `users/${user.uid}/fcm_tokens/${tokenId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'fcm_tokens', tokenId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listMyFcmTokens(uid: string): Promise<FcmTokenRecord[]> {
  const path = `users/${uid}/fcm_tokens`;
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'fcm_tokens'));
    return snap.docs.map((d) => d.data() as FcmTokenRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

