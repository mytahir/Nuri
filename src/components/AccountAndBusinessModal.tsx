import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Archive,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  Eye,
  FlipHorizontal2,
  ImagePlus,
  Layers,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  Maximize2,
  MessageSquare,
  Phone,
  RefreshCw,
  RotateCcw,
  Ruler,
  Send,
  Settings,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Upload,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import {
  AccountType,
  AiPlacementItem,
  BUSINESS_CATEGORIES,
  BusinessCategory,
  CustomerDecision,
  DecorationStylePreset,
  ForegroundNotificationBanner,
  NotificationPreferences,
  PaymentMethod,
  RegisteredBusiness,
  RoomAtmospherePlan,
  StoreClientRequest,
  StoreRating,
  StoreRequestStatus,
  UploadedMaterialItem,
  UserProfileOrderSummary,
} from '../types/spaceScan';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  FIREBASE_AUTH_SETTINGS_URL,
  FIREBASE_PROJECT_ID,
  compressProfileAvatarFile,
  confirmBusinessPaymentReceived,
  getMyBusinessProfile,
  getMyRatingsMap,
  getUserAccountType,
  getUserNotificationPreferences,
  getUserProfilePhotoState,
  getUserProfileRecentOrders,
  listRegisteredBusinesses,
  markCustomerPaymentProofSubmitted,
  saveBusinessProfile,
  saveUserCustomPhoto,
  saveUserNotificationPreferences,
  sendBusinessDesignQuote,
  signInCustomerWithGoogle,
  signOutCustomer,
  submitCustomerOrderResponse,
  submitStoreRating,
  subscribeAuthState,
  subscribeMyCustomerRequests,
  subscribeMyStoreRequests,
  syncUserProfileRecentOrders,
  updateStoreRequestStatus,
} from '../services/firebaseService';
import {
  DECORATION_STYLE_PRESETS,
  formatNaira,
  processGalleryMaterialFile,
  renderPlacedRoomComposite,
  requestAiSpatialPlacement,
} from '../services/placeVisualizerService';
import {
  checkFcmSupport,
  disableFcmNotifications,
  enableFcmNotifications,
  getBrowserNotificationPermission,
  isEmbeddedIframeContext,
  isNotificationAllowedByPreferences,
  notifyBusinessOnCustomerResponse,
  notifyCustomerOnOrderStatus,
  notifyCustomerOnQuoteSent,
  sendTestPushNotification,
  showCoalescedBrowserNotification,
  subscribeForegroundFcmMessages,
  syncExistingFcmTokenSilently,
  syncPreferencesWithServer,
} from '../services/fcmService';

type PortalView = 'choose' | 'client-home' | 'business-form' | 'business-home';
type DeckFilter = 'active' | 'new' | 'archived';

export interface OpenAuthDetail {
  preferredView?: 'choose' | 'business-home';
  focusRequestId?: string;
  onClientSignedIn?: () => void;
}

declare global {
  interface Window {
    __noorPortalData?: {
      businesses: RegisteredBusiness[];
      customerRequests: StoreClientRequest[];
    };
  }
}

function normalizeCustomerName(name?: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return 'Customer';
  return trimmed
    .replace(/\b(?:nuur|noor)\s+client\b/gi, 'noor-smart Customer')
    .replace(/\bclient\b/gi, 'Customer');
}

export const AccountAndBusinessModal: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState<PortalView>('choose');
  const [user, setUser] = useState<User | null>(null);
  const [accountType, setAccountType] = useState<AccountType>('client');
  const [businessProfile, setBusinessProfile] = useState<RegisteredBusiness | null>(null);
  const [registeredBusinesses, setRegisteredBusinesses] = useState<RegisteredBusiness[]>([]);
  const [requests, setRequests] = useState<StoreClientRequest[]>([]);
  const [customerRequests, setCustomerRequests] = useState<StoreClientRequest[]>([]);
  const [deckFilter, setDeckFilter] = useState<DeckFilter>('active');
  const [stackIndex, setStackIndex] = useState(0);
  const [zoomedPhoto, setZoomedPhoto] = useState<{ areaLabel: string; dataUrl: string } | null>(null);

  const [authBusy, setAuthBusy] = useState<'client' | 'business' | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [pendingClientCallback, setPendingClientCallback] = useState<(() => void) | null>(null);

  // Business Registration Form State
  const [bizName, setBizName] = useState('');
  const [bizCategory, setBizCategory] = useState<BusinessCategory>(BUSINESS_CATEGORIES[0]);
  const [bizCity, setBizCity] = useState('');
  const [bizEmail, setBizEmail] = useState('');
  const [bizPhone, setBizPhone] = useState('');
  const [bizDesc, setBizDesc] = useState('');

  // Business AI Space Visualization & Naira Quoting Workspace State (for active front card)
  const [selectedRoomPhotoIdx, setSelectedRoomPhotoIdx] = useState(0);
  const [galleryMaterials, setGalleryMaterials] = useState<UploadedMaterialItem[]>([]);
  const [generatedPreviewUrl, setGeneratedPreviewUrl] = useState<string | null>(null);
  const [designSummary, setDesignSummary] = useState<string | null>(null);
  const [fitAnalysis, setFitAnalysis] = useState<string | null>(null);
  const [decorationStyle, setDecorationStyle] = useState<DecorationStylePreset>('modern-warm');
  const [aiInstruction, setAiInstruction] = useState('');
  const [beautifyEmptyRoom, setBeautifyEmptyRoom] = useState(true);
  const [aiPlacements, setAiPlacements] = useState<AiPlacementItem[]>([]);
  const [aiRoomAtmosphere, setAiRoomAtmosphere] = useState<RoomAtmospherePlan | undefined>(
    undefined
  );
  const [selectedPlacementIdx, setSelectedPlacementIdx] = useState(0);
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);
  const [isGeneratingPlace, setIsGeneratingPlace] = useState(false);
  const [priceNgnInput, setPriceNgnInput] = useState('');
  const [quoteNotesInput, setQuoteNotesInput] = useState('');
  const [isSendingQuote, setIsSendingQuote] = useState(false);
  const [quoteSavedBanner, setQuoteSavedBanner] = useState<string | null>(null);

  // Firebase Cloud Messaging (FCM) Notification State
  const [pushSupported, setPushSupported] = useState(true);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );
  const [pushActive, setPushActive] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);
  const [toastBanner, setToastBanner] = useState<ForegroundNotificationBanner | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsSavedBanner, setPrefsSavedBanner] = useState<string | null>(null);
  const notifPrefsRef = useRef<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const seenStoreReqIdsRef = useRef<Set<string> | null>(null);
  const seenQuotedReqIdsRef = useRef<Set<string> | null>(null);
  const seenBannerKeysRef = useRef<Map<string, number>>(new Map());

  // Customer Profile Photo & Settings Dropdown State
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string | null>(null);
  const [hasCustomPhoto, setHasCustomPhoto] = useState(false);
  const [googlePhotoUrl, setGooglePhotoUrl] = useState<string | null>(null);
  const [avatarImgError, setAvatarImgError] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoStatusMsg, setPhotoStatusMsg] = useState<string | null>(null);
  const [isCustomerMenuOpen, setIsCustomerMenuOpen] = useState(false);
  const [isCustomerAccountOpen, setIsCustomerAccountOpen] = useState(false);
  const [isMyOrdersOpen, setIsMyOrdersOpen] = useState(true);
  const [isNotificationDropdownOpen, setIsNotificationDropdownOpen] = useState(false);
  const [profileRecentOrders, setProfileRecentOrders] = useState<UserProfileOrderSummary[]>([]);
  const [profileOrdersLoading, setProfileOrdersLoading] = useState(false);
  const [profileOrdersError, setProfileOrdersError] = useState<string | null>(null);
  const customerMenuRef = useRef<HTMLDivElement | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  // Customer Orders Dropdown, Response, Payment Process & Store Ratings State
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [proceedOrderId, setProceedOrderId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [paymentMethodByReq, setPaymentMethodByReq] = useState<Record<string, PaymentMethod>>({});
  const [orderActionBusyId, setOrderActionBusyId] = useState<string | null>(null);
  const [orderFeedbackByReq, setOrderFeedbackByReq] = useState<Record<string, string>>({});
  const [myRatingsMap, setMyRatingsMap] = useState<Record<string, StoreRating>>({});
  const [ratingHoverMap, setRatingHoverMap] = useState<Record<string, number>>({});
  const [ratingDraftScore, setRatingDraftScore] = useState<Record<string, number>>({});
  const [ratingDraftText, setRatingDraftText] = useState<Record<string, string>>({});
  const [ratingBusyBizId, setRatingBusyBizId] = useState<string | null>(null);

  const emitInAppToastOnce = useCallback((banner: ForegroundNotificationBanner) => {
    const key = `${banner.requestId || banner.title}:${banner.notificationType || 'msg'}`;
    const now = Date.now();
    const prevTs = seenBannerKeysRef.current.get(key);
    if (prevTs && now - prevTs < 4500) return;
    seenBannerKeysRef.current.set(key, now);
    setToastBanner(banner);
  }, []);

  useEffect(() => {
    notifPrefsRef.current = notifPrefs;
  }, [notifPrefs]);

  const populateFormFromBusiness = useCallback((biz: RegisteredBusiness | null, u: User | null) => {
    setBizName(biz?.businessName || '');
    setBizCategory(biz?.category || BUSINESS_CATEGORIES[0]);
    setBizCity(biz?.city || '');
    setBizEmail(biz?.contactEmail || u?.email || '');
    setBizPhone(biz?.phone || '');
    setBizDesc(biz?.description || '');
  }, []);

  const unreadNewCount = useMemo(
    () => requests.filter((r) => r.status === 'new').length,
    [requests]
  );

  const customerQuoteBadgeCount = useMemo(
    () => customerRequests.filter((r) => r.status === 'quoted').length,
    [customerRequests]
  );

  // Sync Businesses + Customer/Business Requests to top Search Bar
  useEffect(() => {
    window.__noorPortalData = {
      businesses: registeredBusinesses,
      customerRequests: accountType === 'business' ? requests : customerRequests,
    };
  }, [registeredBusinesses, accountType, requests, customerRequests]);

  // Keep #account-portal-btn, #smart-cam-fab mode, PWA App Badge, and body.business-mode synced
  useEffect(() => {
    const btn = document.getElementById('account-portal-btn');
    const fab = document.getElementById('smart-cam-fab');
    const isBusiness = Boolean(user && accountType === 'business');

    document.body.classList.toggle('business-mode', isBusiness);
    if (isBusiness) {
      document.body.classList.remove('menu', 'drawer');
    }

    const activeCount = isBusiness ? unreadNewCount : user ? customerQuoteBadgeCount : 0;
    const badgeLabel = activeCount > 99 ? '99+' : String(activeCount);

    // Sync PWA home-screen app icon badge (Android/iOS/Desktop Badging API)
    const navWithBadge = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (activeCount > 0 && typeof navWithBadge.setAppBadge === 'function') {
      navWithBadge.setAppBadge(activeCount).catch(() => {});
    } else if (activeCount === 0 && typeof navWithBadge.clearAppBadge === 'function') {
      navWithBadge.clearAppBadge().catch(() => {});
    }

    document.title =
      activeCount > 0
        ? `(${badgeLabel}) noor-smart — Kitchenware & Living`
        : 'noor-smart — Kitchenware & Living';

    if (fab) {
      fab.setAttribute('data-mode', isBusiness ? 'business' : 'client');
      fab.setAttribute(
        'aria-label',
        isBusiness ? 'Open Business Requests & AI Studio' : 'Open smart full-screen camera'
      );
      fab.setAttribute(
        'title',
        isBusiness ? 'Business Requests & AI Studio' : 'Smart Camera'
      );
    }

    if (!btn) return;
    const iconEl = btn.querySelector('.ap-icon') as HTMLElement | null;
    const labelEl = btn.querySelector('.ap-label');
    const badgeEl = btn.querySelector('.ap-badge') as HTMLElement | null;

    const renderDefaultUserSvg = (target: HTMLElement) => {
      target.replaceChildren();
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '14');
      svg.setAttribute('height', '14');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2');
      const circle = document.createElementNS(svgNS, 'circle');
      circle.setAttribute('cx', '12');
      circle.setAttribute('cy', '7');
      circle.setAttribute('r', '4');
      svg.appendChild(path);
      svg.appendChild(circle);
      target.appendChild(svg);
    };

    if (iconEl) {
      const effectiveAvatar = user && !avatarImgError ? profilePhotoUrl || user.photoURL : null;
      if (effectiveAvatar) {
        const existingImg = iconEl.querySelector('img');
        if (!existingImg || existingImg.getAttribute('src') !== effectiveAvatar) {
          iconEl.replaceChildren();
          const img = document.createElement('img');
          img.src = effectiveAvatar;
          img.alt = '';
          img.referrerPolicy = 'no-referrer';
          img.onerror = () => {
            setAvatarImgError(true);
            renderDefaultUserSvg(iconEl);
          };
          iconEl.appendChild(img);
        }
      } else if (!iconEl.querySelector('svg')) {
        renderDefaultUserSvg(iconEl);
      }
    }

    if (!user) {
      if (labelEl) labelEl.textContent = 'Sign In';
      btn.setAttribute('data-mode', 'signed-out');
      if (badgeEl) {
        badgeEl.textContent = '';
        badgeEl.style.display = 'none';
      }
      return;
    }

    if (isBusiness) {
      if (labelEl) {
        labelEl.textContent = businessProfile?.businessName
          ? businessProfile.businessName
          : user.displayName || 'Business';
      }
      btn.setAttribute('data-mode', 'business');
    } else {
      const customerName =
        user.displayName || (user.email ? user.email.split('@')[0] : 'Customer');
      if (labelEl) labelEl.textContent = customerName;
      btn.setAttribute('data-mode', 'client');
    }

    if (badgeEl) {
      if (activeCount > 0) {
        badgeEl.textContent = badgeLabel;
        badgeEl.style.display = 'inline-flex';
      } else {
        badgeEl.textContent = '';
        badgeEl.style.display = 'none';
      }
    }
  }, [
    user,
    accountType,
    businessProfile,
    unreadNewCount,
    customerQuoteBadgeCount,
    profilePhotoUrl,
    avatarImgError,
  ]);

  // Subscribe to Firebase auth state and load accountType / businessProfile
  useEffect(() => {
    const unsub = subscribeAuthState(async (u) => {
      setUser(u);
      if (!u) {
        setAccountType('client');
        setBusinessProfile(null);
        setRegisteredBusinesses([]);
        setRequests([]);
        setMyRatingsMap({});
        setExpandedOrderIds({});
        setProceedOrderId(null);
        setProfilePhotoUrl(null);
        setHasCustomPhoto(false);
        setGooglePhotoUrl(null);
        setAvatarImgError(false);
        setPhotoStatusMsg(null);
        setIsCustomerMenuOpen(false);
        setIsCustomerAccountOpen(false);
        setIsMyOrdersOpen(true);
        setIsNotificationDropdownOpen(false);
        setProfileRecentOrders([]);
        setProfileOrdersError(null);
        return;
      }
      setAvatarImgError(false);
      setProfilePhotoUrl(u.photoURL || null);
      setGooglePhotoUrl(u.photoURL || null);
      try {
        const type = await getUserAccountType(u.uid);
        setAccountType(type);
        const biz = await getMyBusinessProfile(u.uid);
        setBusinessProfile(biz);
        populateFormFromBusiness(biz, u);
        getUserProfilePhotoState(u.uid, u.photoURL)
          .then((photoState) => {
            setProfilePhotoUrl(photoState.photoUrl);
            setHasCustomPhoto(photoState.hasCustomPhoto);
            setGooglePhotoUrl(photoState.googlePhotoUrl);
            setAvatarImgError(false);
          })
          .catch(() => {});
        getUserNotificationPreferences(u.uid)
          .then((prefs) => {
            setNotifPrefs(prefs);
            void syncPreferencesWithServer(u, prefs);
          })
          .catch(() => {});
        listRegisteredBusinesses()
          .then((list) => setRegisteredBusinesses(list))
          .catch(() => {});
        getMyRatingsMap(u.uid)
          .then((ratings) => setMyRatingsMap(ratings))
          .catch(() => {});
        getUserProfileRecentOrders(u.uid)
          .then((orders) => setProfileRecentOrders(orders))
          .catch(() => {});
      } catch {
        // fallback cleanly
      }
    });
    const onBizUpdated = () => {
      listRegisteredBusinesses()
        .then((list) => setRegisteredBusinesses(list))
        .catch(() => {});
    };
    window.addEventListener('nuur:businesses-updated', onBizUpdated);
    return () => {
      unsub();
      window.removeEventListener('nuur:businesses-updated', onBizUpdated);
    };
  }, [populateFormFromBusiness]);

  // Real-time subscription to Store Customer Requests when signed in as a registered business
  useEffect(() => {
    if (!user || !businessProfile) {
      setRequests([]);
      seenStoreReqIdsRef.current = null;
      return;
    }
    const unsub = subscribeMyStoreRequests(user.uid, (list) => {
      if (seenStoreReqIdsRef.current === null) {
        seenStoreReqIdsRef.current = new Set(list.map((r) => r.requestId));
      } else {
        for (const item of list) {
          if (!seenStoreReqIdsRef.current.has(item.requestId)) {
            seenStoreReqIdsRef.current.add(item.requestId);
            if (item.status === 'new') {
              const title = `New ${item.roomType} Scan Request`;
              const body = `${normalizeCustomerName(item.clientName)} shared room photos & dimensions with ${item.businessName}.`;
              emitInAppToastOnce({
                id: `snap_${item.requestId}_${Date.now()}`,
                title,
                body,
                notificationType: 'new_store_request',
                requestId: item.requestId,
                targetRole: 'business',
              });
              void showCoalescedBrowserNotification({
                title,
                body,
                tag: `nuur-req-${item.requestId}-new_store_request`,
                data: {
                  notificationType: 'new_store_request',
                  requestId: item.requestId,
                  targetRole: 'business',
                  url: '/',
                },
              });
            }
          }
        }
      }
      setRequests(list);
      setStackIndex((prev) => (list.length === 0 ? 0 : Math.min(prev, list.length - 1)));
    });
    return () => unsub();
  }, [user, businessProfile, emitInAppToastOnce]);

  // Real-time subscription to Customer's own sent store requests & incoming Naira quotes/visualizations
  useEffect(() => {
    if (!user) {
      setCustomerRequests([]);
      seenQuotedReqIdsRef.current = null;
      return;
    }
    const unsub = subscribeMyCustomerRequests(user.uid, (list) => {
      if (seenQuotedReqIdsRef.current === null) {
        seenQuotedReqIdsRef.current = new Set(
          list.filter((r) => r.status === 'quoted').map((r) => r.requestId)
        );
      } else {
        for (const item of list) {
          if (item.status === 'quoted' && !seenQuotedReqIdsRef.current.has(item.requestId)) {
            seenQuotedReqIdsRef.current.add(item.requestId);
            if (notifPrefsRef.current.orderQuotes) {
              const title = `${item.businessName} sent your Design & Quote`;
              const body = `Your ${item.roomType} quote (${formatNaira(item.quotedPriceNgn)}) is ready to view.`;
              emitInAppToastOnce({
                id: `snap_${item.requestId}_${Date.now()}`,
                title,
                body,
                notificationType: 'quote_ready',
                requestId: item.requestId,
                targetRole: 'client',
              });
              void showCoalescedBrowserNotification({
                title,
                body,
                tag: `nuur-req-${item.requestId}-quote_ready`,
                data: {
                  notificationType: 'quote_ready',
                  requestId: item.requestId,
                  targetRole: 'client',
                  url: '/',
                },
              });
            }
          }
        }
      }
      setCustomerRequests(list);
      void syncUserProfileRecentOrders(user, list)
        .then((synced) => setProfileRecentOrders(synced))
        .catch(() => {});
    });
    return () => unsub();
  }, [user, emitInAppToastOnce]);

  const fetchProfileRecentOrders = useCallback(async (uid: string) => {
    setProfileOrdersLoading(true);
    setProfileOrdersError(null);
    try {
      const orders = await getUserProfileRecentOrders(uid);
      setProfileRecentOrders(orders);
    } catch (err) {
      setProfileOrdersError(
        err instanceof Error ? err.message : 'Unable to fetch recent orders from your profile.'
      );
    } finally {
      setProfileOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isCustomerMenuOpen && user) {
      void fetchProfileRecentOrders(user.uid);
    }
  }, [isCustomerMenuOpen, user, fetchProfileRecentOrders]);

  // Check FCM support, auto-sync granted tokens, and listen to foreground FCM messages & SW clicks
  useEffect(() => {
    let active = true;
    void checkFcmSupport().then((supported) => {
      if (active) {
        setPushSupported(supported);
        setPushPermission(getBrowserNotificationPermission());
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setPushActive(false);
      setPushStatusMsg(null);
      return;
    }
    let cancelled = false;
    const syncPush = () => {
      const perm = getBrowserNotificationPermission();
      if (!cancelled) {
        setPushPermission(perm);
      }
      void syncExistingFcmTokenSilently(user, accountType).then((res) => {
        if (!cancelled) {
          setPushPermission(getBrowserNotificationPermission());
          setPushActive(res.active);
        }
      });
    };

    syncPush();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncPush();
      }
    };
    const onFocus = () => syncPush();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, accountType]);

  useEffect(() => {
    let unsubMsg: (() => void) | null = null;
    let cancelled = false;
    void subscribeForegroundFcmMessages((banner) => {
      if (!cancelled) {
        if (
          banner.targetRole === 'client' &&
          !isNotificationAllowedByPreferences(banner.notificationType, notifPrefsRef.current)
        ) {
          return;
        }
        emitInAppToastOnce(banner);
      }
    }).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unsubMsg = fn;
      }
    });

    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data as
        | { type?: string; data?: { requestId?: string; targetRole?: AccountType } }
        | undefined;
      if (payload?.type === 'NUUR_NOTIFICATION_CLICK') {
        const targetRole = payload.data?.targetRole;
        const focusRequestId = payload.data?.requestId;
        window.dispatchEvent(
          new CustomEvent<OpenAuthDetail>('nuur:open-auth', {
            detail: {
              preferredView: targetRole === 'business' ? 'business-home' : undefined,
              focusRequestId,
            },
          })
        );
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    return () => {
      cancelled = true;
      if (unsubMsg) unsubMsg();
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [emitInAppToastOnce]);

  useEffect(() => {
    if (!toastBanner) return;
    const t = window.setTimeout(() => setToastBanner(null), 8000);
    return () => window.clearTimeout(t);
  }, [toastBanner]);

  const handleEnablePushNotifications = async () => {
    if (!user) return;
    setPushBusy(true);
    setPushStatusMsg(null);
    try {
      const res = await enableFcmNotifications(user, accountType, { promptUser: true });
      setPushPermission(res.permission);
      if (res.ok) {
        setPushActive(true);
        setPushStatusMsg(
          accountType === 'business'
            ? 'Business push alerts active on this device.'
            : 'Customer quote push alerts active on this device.'
        );
      } else {
        setPushActive(false);
        setPushStatusMsg(res.reason || 'Could not enable push notifications.');
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePushNotifications = async () => {
    if (!user) return;
    setPushBusy(true);
    setPushStatusMsg(null);
    try {
      await disableFcmNotifications(user);
      setPushActive(false);
      setPushStatusMsg('Push alerts paused on this device.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    if (!user) return;
    setPushBusy(true);
    setPushStatusMsg(null);
    try {
      const res = await sendTestPushNotification(user, accountType);
      if (res.ok && res.sent > 0) {
        setPushStatusMsg(
          `Test FCM push delivered to ${res.sent} registered device${res.sent === 1 ? '' : 's'}.`
        );
      } else {
        setPushStatusMsg(
          res.reason ||
            'No active push tokens reached. Click Pause Alerts and Enable Push Alerts again.'
        );
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleToggleNotifPref = async (
    key: 'orderQuotes' | 'orderStatus' | 'promoOffers' | 'promoRestocks'
  ) => {
    if (!user) return;
    const prev = notifPrefs;
    const next: NotificationPreferences = {
      ...prev,
      [key]: !prev[key],
    };
    setNotifPrefs(next);
    setPrefsSaving(true);
    setPrefsSavedBanner(null);
    try {
      const saved = await saveUserNotificationPreferences(user, next);
      setNotifPrefs(saved);
      void syncPreferencesWithServer(user, saved);
      setPrefsSavedBanner('Preferences saved');
      window.setTimeout(() => {
        setPrefsSavedBanner((cur) => (cur === 'Preferences saved' ? null : cur));
      }, 2400);
    } catch (err) {
      setNotifPrefs(prev);
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to save notification preferences.'
      );
    } finally {
      setPrefsSaving(false);
    }
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    setPhotoBusy(true);
    setPhotoStatusMsg(null);
    setErrorMsg(null);
    try {
      const compressed = await compressProfileAvatarFile(file);
      const saved = await saveUserCustomPhoto(user, compressed);
      setProfilePhotoUrl(saved.photoUrl);
      setHasCustomPhoto(saved.hasCustomPhoto);
      setGooglePhotoUrl(saved.googlePhotoUrl);
      setAvatarImgError(false);
      setPhotoStatusMsg('Profile photo updated.');
      window.setTimeout(() => {
        setPhotoStatusMsg((cur) => (cur === 'Profile photo updated.' ? null : cur));
      }, 2600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update profile photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleResetToGooglePhoto = async () => {
    if (!user) return;
    setPhotoBusy(true);
    setPhotoStatusMsg(null);
    setErrorMsg(null);
    try {
      const saved = await saveUserCustomPhoto(user, null);
      setProfilePhotoUrl(saved.photoUrl);
      setHasCustomPhoto(saved.hasCustomPhoto);
      setGooglePhotoUrl(saved.googlePhotoUrl);
      setAvatarImgError(false);
      setPhotoStatusMsg(
        saved.googlePhotoUrl ? 'Restored Google profile photo.' : 'Custom photo removed.'
      );
      window.setTimeout(() => {
        setPhotoStatusMsg((cur) =>
          cur === 'Restored Google profile photo.' || cur === 'Custom photo removed.' ? null : cur
        );
      }, 2600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reset profile photo.');
    } finally {
      setPhotoBusy(false);
    }
  };

  // Listen for clicks on #account-portal-btn and custom window event 'nuur:open-auth'
  useEffect(() => {
    const openPortal = (detail?: OpenAuthDetail) => {
      setErrorMsg(null);
      setZoomedPhoto(null);
      if (detail?.onClientSignedIn) {
        setPendingClientCallback(() => detail.onClientSignedIn!);
      } else {
        setPendingClientCallback(null);
      }

      if (detail?.focusRequestId && user && accountType === 'business') {
        const idx = requests.findIndex((r) => r.requestId === detail.focusRequestId);
        if (idx >= 0) {
          setDeckFilter(requests[idx].status === 'archived' ? 'archived' : 'active');
          setStackIndex(idx);
        }
        setView(businessProfile ? 'business-home' : 'business-form');
      } else if (detail?.preferredView === 'business-home' && user && accountType === 'business') {
        setView(businessProfile ? 'business-home' : 'business-form');
      } else if (detail?.onClientSignedIn) {
        setView('choose');
      } else if (user && accountType === 'business') {
        setView(businessProfile ? 'business-home' : 'business-form');
      } else if (user && accountType === 'client') {
        if (detail?.focusRequestId) {
          setExpandedOrderIds((prev) => ({ ...prev, [detail.focusRequestId!]: true }));
        }
        setView('client-home');
      } else {
        setView('choose');
      }
      setIsCustomerMenuOpen(false);
      setIsCustomerAccountOpen(false);
      setIsNotificationDropdownOpen(false);
      setIsOpen(true);
    };

    const onNavBtnClick = (e: Event) => {
      e.preventDefault();
      openPortal();
    };

    const onCustomOpen = (e: Event) => {
      const ce = e as CustomEvent<OpenAuthDetail | undefined>;
      openPortal(ce.detail);
    };

    const navBtn = document.getElementById('account-portal-btn');
    const navBizReqLink = document.getElementById('nav-business-requests');
    if (navBtn) navBtn.addEventListener('click', onNavBtnClick);
    if (navBizReqLink) navBizReqLink.addEventListener('click', onNavBtnClick);
    window.addEventListener('nuur:open-auth', onCustomOpen);

    return () => {
      if (navBtn) navBtn.removeEventListener('click', onNavBtnClick);
      if (navBizReqLink) navBizReqLink.removeEventListener('click', onNavBtnClick);
      window.removeEventListener('nuur:open-auth', onCustomOpen);
    };
  }, [user, accountType, businessProfile, requests]);

  // Close Customer dropdown on outside click
  useEffect(() => {
    if (!isCustomerMenuOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (customerMenuRef.current && target && !customerMenuRef.current.contains(target)) {
        setIsCustomerMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [isCustomerMenuOpen]);

  // Lock home page scroll while full-page portal is open
  useEffect(() => {
    if (!isOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isOpen]);

  // Escape key support
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomedPhoto) {
          setZoomedPhoto(null);
        } else if (isCustomerMenuOpen) {
          setIsCustomerMenuOpen(false);
        } else {
          setIsOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, zoomedPhoto, isCustomerMenuOpen]);

  const handleGoogleSignInOption = async (chosenType: AccountType) => {
    setErrorMsg(null);
    setAuthBusy(chosenType);
    try {
      const signedUser = await signInCustomerWithGoogle(chosenType);
      setUser(signedUser);
      setAccountType(chosenType);
      setAvatarImgError(false);
      setProfilePhotoUrl(signedUser.photoURL || null);
      setGooglePhotoUrl(signedUser.photoURL || null);
      getUserProfilePhotoState(signedUser.uid, signedUser.photoURL)
        .then((photoState) => {
          setProfilePhotoUrl(photoState.photoUrl);
          setHasCustomPhoto(photoState.hasCustomPhoto);
          setGooglePhotoUrl(photoState.googlePhotoUrl);
          setAvatarImgError(false);
        })
        .catch(() => {});
      window.dispatchEvent(new CustomEvent('nuur:auth-changed', { detail: { accountType: chosenType } }));

      if (chosenType === 'business') {
        const existingBiz = await getMyBusinessProfile(signedUser.uid);
        setBusinessProfile(existingBiz);
        populateFormFromBusiness(existingBiz, signedUser);
        setView(existingBiz ? 'business-home' : 'business-form');
      } else {
        if (pendingClientCallback) {
          const cb = pendingClientCallback;
          setPendingClientCallback(null);
          setIsOpen(false);
          cb();
        } else {
          setView('client-home');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.';
      setErrorMsg(msg);
    } finally {
      setAuthBusy(null);
    }
  };

  const handleSaveBusinessForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!bizName.trim() || !bizCity.trim()) {
      setErrorMsg('Please enter your Business / Store Name and City.');
      return;
    }
    setErrorMsg(null);
    setFormBusy(true);
    try {
      const saved = await saveBusinessProfile(user, {
        businessName: bizName,
        category: bizCategory,
        city: bizCity,
        contactEmail: bizEmail || user.email || '',
        phone: bizPhone,
        description: bizDesc,
      });
      setBusinessProfile(saved);
      setAccountType('business');
      window.dispatchEvent(new CustomEvent('nuur:businesses-updated'));
      window.dispatchEvent(new CustomEvent('nuur:auth-changed', { detail: { accountType: 'business' } }));
      setView('business-home');

      const perm = getBrowserNotificationPermission();
      if (perm === 'granted') {
        void syncExistingFcmTokenSilently(user, 'business').then((res) => {
          setPushPermission(getBrowserNotificationPermission());
          setPushActive(res.active);
        });
      } else if (perm === 'default' && !isEmbeddedIframeContext()) {
        void enableFcmNotifications(user, 'business', { promptUser: true }).then((res) => {
          setPushPermission(res.permission);
          setPushActive(res.ok);
          if (res.ok) {
            setPushStatusMsg('Store push alerts active on this device for incoming customer room scans.');
          } else if (res.reason) {
            setPushStatusMsg(res.reason);
          }
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save business details.');
    } finally {
      setFormBusy(false);
    }
  };

  const handleSignOutAll = async () => {
    setRequests([]);
    await signOutCustomer();
    setUser(null);
    setBusinessProfile(null);
    setAccountType('client');
    setProfilePhotoUrl(null);
    setHasCustomPhoto(false);
    setGooglePhotoUrl(null);
    setAvatarImgError(false);
    setPhotoStatusMsg(null);
    setIsCustomerMenuOpen(false);
    setIsCustomerAccountOpen(false);
    setIsNotificationDropdownOpen(false);
    setView('choose');
    window.dispatchEvent(new CustomEvent('nuur:auth-changed', { detail: { accountType: null } }));
  };

  const filteredRequests = useMemo(() => {
    if (deckFilter === 'new') return requests.filter((r) => r.status === 'new');
    if (deckFilter === 'archived') return requests.filter((r) => r.status === 'archived');
    return requests.filter((r) => r.status !== 'archived');
  }, [requests, deckFilter]);

  useEffect(() => {
    setStackIndex(0);
  }, [deckFilter]);

  const safeStackIndex =
    filteredRequests.length === 0 ? 0 : Math.min(stackIndex, filteredRequests.length - 1);

  const visibleStackCards = useMemo(() => {
    if (filteredRequests.length === 0) return [];
    const rotated = [
      ...filteredRequests.slice(safeStackIndex),
      ...filteredRequests.slice(0, safeStackIndex),
    ];
    return rotated.slice(0, Math.min(4, rotated.length));
  }, [filteredRequests, safeStackIndex]);

  const activeFrontRequest = visibleStackCards[0] ?? null;

  // Hydrate staging workspace when switching active front card
  useEffect(() => {
    setSelectedRoomPhotoIdx(0);
    setDesignSummary(null);
    setFitAnalysis(null);
    setAiPlacements([]);
    setAiRoomAtmosphere(undefined);
    setSelectedPlacementIdx(0);
    setShowOriginalCompare(false);
    setAiInstruction('');
    setQuoteSavedBanner(null);
    if (!activeFrontRequest) {
      setGalleryMaterials([]);
      setGeneratedPreviewUrl(null);
      setPriceNgnInput('');
      setQuoteNotesInput('');
      return;
    }
    setGalleryMaterials(
      (activeFrontRequest.materialPreviews || []).map((m, idx) => ({
        materialId: `saved_${activeFrontRequest.requestId}_${idx}`,
        label: m.label,
        dataUrl: m.dataUrl,
      }))
    );
    setGeneratedPreviewUrl(activeFrontRequest.generatedDesignImageUrl || null);
    setPriceNgnInput(
      typeof activeFrontRequest.quotedPriceNgn === 'number'
        ? String(activeFrontRequest.quotedPriceNgn)
        : ''
    );
    setQuoteNotesInput(activeFrontRequest.businessQuoteNotes || '');
  }, [activeFrontRequest?.requestId]);

  const handleCycleCard = (dir: 1 | -1) => {
    if (filteredRequests.length <= 1) return;
    setStackIndex((prev) => (prev + dir + filteredRequests.length) % filteredRequests.length);
  };

  const handleStatusChange = async (reqId: string, nextStatus: StoreRequestStatus) => {
    try {
      await updateStoreRequestStatus(reqId, nextStatus);
      if (nextStatus === 'reviewed' && user) {
        const targetReq = requests.find((r) => r.requestId === reqId);
        if (targetReq) {
          const pushRes = await notifyCustomerOnOrderStatus({
            user,
            clientUid: targetReq.clientUid,
            businessName: businessProfile?.businessName || targetReq.businessName,
            requestId: targetReq.requestId,
            roomType: targetReq.roomType,
            statusLabel: 'Reviewed',
          });
          if (activeFrontRequest?.requestId === reqId) {
            setQuoteSavedBanner(
              pushRes.sent > 0
                ? `Marked Reviewed — push alert delivered to ${normalizeCustomerName(targetReq.clientName)}.`
                : `Marked Reviewed (${pushRes.reason || 'customer has not enabled device push alerts yet'}).`
            );
          }
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update request status.');
    }
  };

  const handleCustomerRespondToQuote = async (
    req: StoreClientRequest,
    decision: CustomerDecision
  ) => {
    if (!user) return;
    const replyText = (replyDrafts[req.requestId] || '').trim();
    if (decision === 'changes_requested' && !replyText) {
      setErrorMsg('Please write your response or question for the store before sending.');
      return;
    }
    setErrorMsg(null);
    setOrderActionBusyId(req.requestId);
    try {
      await submitCustomerOrderResponse({
        requestId: req.requestId,
        decision,
        customerReply: replyText,
        startPayment: false,
      });
      const customerLabel = normalizeCustomerName(user.displayName || req.clientName);
      await notifyBusinessOnCustomerResponse({
        user,
        businessId: req.businessId,
        customerName: customerLabel,
        requestId: req.requestId,
        roomType: req.roomType,
        title: `${customerLabel} responded to your ${req.roomType} quote`,
        body:
          replyText ||
          (decision === 'accepted'
            ? `Customer prefers the Design & Quote (${formatNaira(req.quotedPriceNgn)}).`
            : 'Customer requested an update on the Design & Quote.'),
      });
      setOrderFeedbackByReq((prev) => ({
        ...prev,
        [req.requestId]: `Response sent to ${req.businessName}.`,
      }));
      setReplyDrafts((prev) => ({ ...prev, [req.requestId]: '' }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send your response to the store.');
    } finally {
      setOrderActionBusyId(null);
    }
  };

  const handleStartCustomerPaymentProcess = async (req: StoreClientRequest) => {
    if (!user) return;
    const method: PaymentMethod = paymentMethodByReq[req.requestId] || 'bank_transfer';
    const replyText = (replyDrafts[req.requestId] || '').trim();
    const amount = typeof req.quotedPriceNgn === 'number' ? req.quotedPriceNgn : 0;

    setErrorMsg(null);
    setOrderActionBusyId(req.requestId);
    try {
      const result = await submitCustomerOrderResponse({
        requestId: req.requestId,
        decision: 'accepted',
        customerReply: replyText || 'Accepted Design & Quote — payment process started.',
        paymentMethod: method,
        paymentAmountNgn: amount,
        startPayment: true,
      });
      const customerLabel = normalizeCustomerName(user.displayName || req.clientName);
      await notifyBusinessOnCustomerResponse({
        user,
        businessId: req.businessId,
        customerName: customerLabel,
        requestId: req.requestId,
        roomType: req.roomType,
        title: `${customerLabel} started payment (${formatNaira(amount)})`,
        body: `Design & Quote accepted for ${req.roomType}. Ref: ${result.paymentReference || 'Pending'}.`,
      });
      setProceedOrderId(null);
      setOrderFeedbackByReq((prev) => ({
        ...prev,
        [req.requestId]: `Payment process started (${result.paymentReference || 'Active'}). Follow the store payment details below to settle.`,
      }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start payment process.');
    } finally {
      setOrderActionBusyId(null);
    }
  };

  const handleCustomerMarkPaymentSent = async (req: StoreClientRequest) => {
    if (!user) return;
    const note = (replyDrafts[req.requestId] || '').trim();
    setErrorMsg(null);
    setOrderActionBusyId(req.requestId);
    try {
      await markCustomerPaymentProofSubmitted(req.requestId, note || undefined);
      const customerLabel = normalizeCustomerName(user.displayName || req.clientName);
      await notifyBusinessOnCustomerResponse({
        user,
        businessId: req.businessId,
        customerName: customerLabel,
        requestId: req.requestId,
        roomType: req.roomType,
        title: `Payment sent by ${customerLabel}`,
        body: `Customer notified that ${formatNaira(req.paymentAmountNgn || req.quotedPriceNgn)} (${req.paymentReference || 'Order'}) was paid. Please confirm receipt.`,
      });
      setReplyDrafts((prev) => ({ ...prev, [req.requestId]: '' }));
      setOrderFeedbackByReq((prev) => ({
        ...prev,
        [req.requestId]: `${req.businessName} has been notified of your payment.`,
      }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit payment notification.');
    } finally {
      setOrderActionBusyId(null);
    }
  };

  const handleBusinessConfirmPayment = async (req: StoreClientRequest) => {
    if (!user) return;
    setErrorMsg(null);
    setOrderActionBusyId(req.requestId);
    try {
      await confirmBusinessPaymentReceived(req.requestId);
      const pushRes = await notifyCustomerOnOrderStatus({
        user,
        clientUid: req.clientUid,
        businessName: businessProfile?.businessName || req.businessName,
        requestId: req.requestId,
        roomType: req.roomType,
        statusLabel: 'Payment Confirmed',
      });
      if (activeFrontRequest?.requestId === req.requestId) {
        setQuoteSavedBanner(
          pushRes.sent > 0
            ? `Payment confirmed — push receipt sent to ${normalizeCustomerName(req.clientName)}.`
            : `Payment confirmed for ${normalizeCustomerName(req.clientName)}.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to confirm payment.');
    } finally {
      setOrderActionBusyId(null);
    }
  };

  const handleSubmitCustomerRating = async (req: StoreClientRequest) => {
    if (!user) return;
    const existing = myRatingsMap[req.businessId];
    const score = ratingDraftScore[req.businessId] ?? existing?.rating ?? 5;
    const review = ratingDraftText[req.businessId] ?? existing?.review ?? '';

    setErrorMsg(null);
    setRatingBusyBizId(req.businessId);
    try {
      const saved = await submitStoreRating({
        user,
        businessId: req.businessId,
        rating: score,
        review,
        requestId: req.requestId,
      });
      setMyRatingsMap((prev) => ({ ...prev, [req.businessId]: saved }));
      listRegisteredBusinesses()
        .then((list) => setRegisteredBusinesses(list))
        .catch(() => {});
      setOrderFeedbackByReq((prev) => ({
        ...prev,
        [req.requestId]: `Thank you! Your ${saved.rating}★ rating for ${req.businessName} is live for other customers.`,
      }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save store rating.');
    } finally {
      setRatingBusyBizId(null);
    }
  };

  const handleGalleryFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMsg(null);
    setQuoteSavedBanner(null);
    const remainingSlots = Math.max(0, 4 - galleryMaterials.length);
    if (remainingSlots === 0) {
      setErrorMsg('You can attach up to 4 Gallery items per visualization.');
      return;
    }

    try {
      const processed = await Promise.all(
        files.slice(0, remainingSlots).map((file) => processGalleryMaterialFile(file))
      );
      setGalleryMaterials((prev) => [...prev, ...processed].slice(0, 4));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to read selected gallery image(s).'
      );
    }
  };

  const handleMaterialLabelChange = (materialId: string, label: string) => {
    setGalleryMaterials((prev) =>
      prev.map((m) => (m.materialId === materialId ? { ...m, label } : m))
    );
  };

  const handleRemoveMaterial = (materialId: string) => {
    setGalleryMaterials((prev) => prev.filter((m) => m.materialId !== materialId));
  };

  const rerenderCompositeLive = async (
    req: StoreClientRequest,
    nextPlacements: AiPlacementItem[],
    nextAtmo = aiRoomAtmosphere,
    nextStyle = decorationStyle,
    nextBeautify = beautifyEmptyRoom
  ) => {
    const roomPhoto = req.photoPreviews?.[selectedRoomPhotoIdx] || req.photoPreviews?.[0];
    if (!roomPhoto || nextPlacements.length === 0) return;
    setAiPlacements(nextPlacements);
    try {
      const compositeDataUrl = await renderPlacedRoomComposite({
        roomPhotoDataUrl: roomPhoto.dataUrl,
        items: galleryMaterials,
        placements: nextPlacements,
        roomAtmosphere: nextAtmo,
        stylePreset: nextStyle,
        beautifyEmptyRoom: nextBeautify,
      });
      setGeneratedPreviewUrl(compositeDataUrl);
    } catch {
      // ignore transient canvas re-render issue
    }
  };

  const handleUpdatePlacementField = (
    req: StoreClientRequest,
    idx: number,
    updater: (cur: AiPlacementItem) => AiPlacementItem
  ) => {
    if (idx < 0 || idx >= aiPlacements.length) return;
    const next = aiPlacements.map((p, i) => (i === idx ? updater(p) : p));
    void rerenderCompositeLive(req, next);
  };

  const handleGenerateCustomerPlaceWithItems = async (req: StoreClientRequest) => {
    const roomPhoto = req.photoPreviews?.[selectedRoomPhotoIdx] || req.photoPreviews?.[0];
    if (!roomPhoto) {
      setErrorMsg('This Customer request does not include a captured room photo to stage into.');
      return;
    }
    if (galleryMaterials.length === 0) {
      setErrorMsg('Please upload at least 1 item from your Gallery first (e.g. furniture, sofa, or cookware).');
      return;
    }

    setErrorMsg(null);
    setQuoteSavedBanner(null);
    setShowOriginalCompare(false);
    setIsGeneratingPlace(true);
    try {
      const aiPlan = await requestAiSpatialPlacement({
        roomPhotoDataUrl: roomPhoto.dataUrl,
        roomType: req.roomType,
        selectedProductLine: req.selectedProductLine,
        customerNotes: req.notes,
        lengthM: req.lengthM,
        widthM: req.widthM,
        ceilingHeightM: req.ceilingHeightM,
        decorationStyle,
        businessInstruction: aiInstruction,
        items: galleryMaterials,
      });

      const compositeDataUrl = await renderPlacedRoomComposite({
        roomPhotoDataUrl: roomPhoto.dataUrl,
        items: galleryMaterials,
        placements: aiPlan.placements,
        roomAtmosphere: aiPlan.roomAtmosphere,
        stylePreset: decorationStyle,
        beautifyEmptyRoom,
      });

      setAiPlacements(aiPlan.placements);
      setAiRoomAtmosphere(aiPlan.roomAtmosphere);
      setSelectedPlacementIdx(0);
      setGeneratedPreviewUrl(compositeDataUrl);
      setDesignSummary(aiPlan.designSummary);
      setFitAnalysis(aiPlan.fitAnalysis || null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to generate AI room decoration with your uploaded items.'
      );
    } finally {
      setIsGeneratingPlace(false);
    }
  };

  const handleSendNairaQuote = async (req: StoreClientRequest) => {
    const parsedAmount = Number(priceNgnInput.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Please enter a valid price in Nigerian Naira (₦).');
      return;
    }

    const fallbackRoomPhoto =
      req.photoPreviews?.[selectedRoomPhotoIdx]?.dataUrl || req.photoPreviews?.[0]?.dataUrl || '';
    const imageToSend = generatedPreviewUrl || fallbackRoomPhoto;
    if (!imageToSend) {
      setErrorMsg('Please generate the AI place visualization first before sending your quote.');
      return;
    }

    setErrorMsg(null);
    setQuoteSavedBanner(null);
    setIsSendingQuote(true);
    try {
      await sendBusinessDesignQuote({
        requestId: req.requestId,
        materials: galleryMaterials.map((m) => ({ label: m.label, dataUrl: m.dataUrl })),
        generatedDesignImageUrl: imageToSend,
        quotedPriceNgn: parsedAmount,
        businessQuoteNotes: quoteNotesInput,
      });
      const pushRes = user
        ? await notifyCustomerOnQuoteSent({
            user,
            clientUid: req.clientUid,
            businessName: businessProfile?.businessName || req.businessName,
            requestId: req.requestId,
            roomType: req.roomType,
            formattedPrice: formatNaira(parsedAmount),
          })
        : null;

      const customerLabel = normalizeCustomerName(req.clientName);
      if (pushRes && pushRes.sent > 0) {
        setQuoteSavedBanner(
          `Sent AI visualization & ${formatNaira(parsedAmount)} quote to ${customerLabel} (push delivered to ${pushRes.sent} device${pushRes.sent === 1 ? '' : 's'}).`
        );
      } else if (pushRes && pushRes.skippedByPreference) {
        setQuoteSavedBanner(
          `Sent AI visualization & ${formatNaira(parsedAmount)} quote to ${customerLabel} (customer muted quote push alerts).`
        );
      } else if (pushRes) {
        setQuoteSavedBanner(
          `Sent AI visualization & ${formatNaira(parsedAmount)} quote to ${customerLabel} (saved in-app; ${pushRes.reason || 'customer device push not active yet'}).`
        );
      } else {
        setQuoteSavedBanner(
          `Sent AI visualization & ${formatNaira(parsedAmount)} quote to ${customerLabel}.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send quote to Customer.');
    } finally {
      setIsSendingQuote(false);
    }
  };

  const foregroundToastEl = toastBanner ? (
    <div
      className="fixed bottom-4 right-4 z-[195] flex max-w-sm items-start gap-3 rounded-2xl border border-[#e3dfd3] bg-[#141a4a] p-4 text-white shadow-2xl"
      role="status"
      aria-live="polite"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f7d23a] text-[#141a4a]">
        <BellRing className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-[#f7d23a]">{toastBanner.title}</div>
        <p className="mt-0.5 text-xs leading-snug text-white/90">{toastBanner.body}</p>
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const b = toastBanner;
              setToastBanner(null);
              window.dispatchEvent(
                new CustomEvent<OpenAuthDetail>('nuur:open-auth', {
                  detail: {
                    preferredView: b.targetRole === 'business' ? 'business-home' : undefined,
                    focusRequestId: b.requestId,
                  },
                })
              );
            }}
            className="rounded-lg bg-[#f7d23a] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a] hover:bg-[#eab32e]"
          >
            Open
          </button>
          <button
            type="button"
            onClick={() => setToastBanner(null)}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-white/75 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (!isOpen) return foregroundToastEl;

  return (
    <>
      {foregroundToastEl}
      <div
        className="fixed inset-0 z-[150] flex flex-col overflow-y-auto overscroll-contain bg-[#f6f4ee] text-[#141a4a]"
        role="dialog"
        aria-modal="true"
        aria-label="noor-smart Accounts and Business Portal"
      >
        {/* Top Portal Chrome (Full Page Sticky Header) */}
        <div className="sticky top-0 z-30 border-b border-[#e3dfd3] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-3.5 sm:px-7">
            <div className="relative flex items-center gap-3" ref={customerMenuRef}>
            {view === 'business-home' || view === 'business-form' ? (
              <span className="rounded-lg bg-[#141a4a] px-2.5 py-0.5 text-[11px] font-semibold text-[#f7d23a]">
                Business
              </span>
            ) : view === 'client-home' && user ? (
              <>
                <button
                  type="button"
                  aria-expanded={isCustomerMenuOpen}
                  aria-haspopup="true"
                  onClick={() => setIsCustomerMenuOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    isCustomerMenuOpen
                      ? 'border-[#141a4a] bg-[#141a4a] text-white shadow-sm'
                      : 'border-[#dcd8cc] bg-[#f4f2eb] text-[#141a4a] hover:border-[#141a4a]/40'
                  }`}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#141a4a] text-[#f7d23a]">
                    {(profilePhotoUrl || user.photoURL) && !avatarImgError ? (
                      <img
                        src={profilePhotoUrl || user.photoURL || ''}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarImgError(true)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <UserCheck className="h-3 w-3" />
                    )}
                  </span>
                  <span>Customer</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-200 ${
                      isCustomerMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isCustomerMenuOpen && (
                  <div className="absolute left-0 top-full z-40 mt-2 max-h-[70vh] w-[min(calc(100vw-3.5rem),440px)] overflow-y-auto rounded-2xl border border-[#dcd8cc] bg-white p-4 shadow-2xl">
                    <div className="flex items-center justify-between border-b border-[#eeece5] pb-3">
                      <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#f4f2eb] text-[#141a4a]">
                          <Settings className="h-4 w-4" />
                        </div>
                        <div>
                          <h4 className="text-sm font-semibold text-[#141a4a]">Settings</h4>
                          <p className="text-[11px] text-[#555977]">
                            Account profile and notification preferences
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsCustomerMenuOpen(false)}
                        aria-label="Close customer settings"
                        className="rounded-lg p-1 text-[#555977] transition hover:bg-[#f4f2eb] hover:text-[#141a4a]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-3 space-y-3">
                      {/* Dropdown 1: noor-smart Customer Account */}
                      <div className="overflow-hidden rounded-2xl border border-[#e3dfd3] bg-[#faf8f2]">
                        <button
                          type="button"
                          aria-expanded={isCustomerAccountOpen}
                          onClick={() => setIsCustomerAccountOpen((prev) => !prev)}
                          className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition hover:bg-[#f4f1e6]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#dcd8cc] bg-[#141a4a] text-[#f7d23a]">
                              {(profilePhotoUrl || user.photoURL) && !avatarImgError ? (
                                <img
                                  src={profilePhotoUrl || user.photoURL || ''}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  onError={() => setAvatarImgError(true)}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <UserCheck className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#3a49c9]">
                                noor-smart Customer Account
                              </div>
                              <div className="truncate text-xs font-medium text-[#555977]">
                                {user.displayName || 'noor-smart Customer'} · {user.email}
                              </div>
                            </div>
                          </div>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-[#141a4a] transition-transform duration-200 ${
                              isCustomerAccountOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {isCustomerAccountOpen && (
                          <div className="border-t border-[#e3dfd3] bg-white p-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#dcd8cc] bg-[#141a4a] text-[#f7d23a]">
                                  {(profilePhotoUrl || user.photoURL) && !avatarImgError ? (
                                    <img
                                      src={profilePhotoUrl || user.photoURL || ''}
                                      alt={user.displayName || 'Customer avatar'}
                                      referrerPolicy="no-referrer"
                                      onError={() => setAvatarImgError(true)}
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <UserCheck className="h-5 w-5" />
                                  )}
                                </div>
                                <div>
                                  <div className="text-xs font-semibold text-[#141a4a]">
                                    Profile Picture
                                  </div>
                                  <div className="text-[11px] text-[#555977]">
                                    {hasCustomPhoto
                                      ? 'Custom uploaded photo active'
                                      : user.photoURL
                                        ? 'Synced from your Google account'
                                        : 'Default customer icon'}
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={photoBusy}
                                  onClick={() => avatarFileInputRef.current?.click()}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#141a4a] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#232c75] disabled:opacity-50"
                                >
                                  {photoBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Upload className="h-3.5 w-3.5 text-[#f7d23a]" />
                                  )}
                                  Change Photo
                                </button>

                                {hasCustomPhoto && (
                                  <button
                                    type="button"
                                    disabled={photoBusy}
                                    onClick={handleResetToGooglePhoto}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#dcd8cc] bg-white px-3 py-1.5 text-xs font-semibold text-[#141a4a] transition hover:bg-[#faf8f2] disabled:opacity-50"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    {googlePhotoUrl || user.photoURL
                                      ? 'Use Google Photo'
                                      : 'Remove Photo'}
                                  </button>
                                )}
                              </div>
                            </div>

                            {photoStatusMsg && (
                              <div className="mt-2 text-[11px] font-medium text-emerald-700">
                                {photoStatusMsg}
                              </div>
                            )}

                            <div className="mt-3 grid gap-2 rounded-xl border border-[#eeece5] bg-[#faf8f2] p-3 text-xs sm:grid-cols-2">
                              <div>
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                  Account Name
                                </div>
                                <div className="mt-0.5 font-medium text-[#141a4a]">
                                  {user.displayName || 'noor-smart Customer'}
                                </div>
                              </div>
                              <div>
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                  Email Address
                                </div>
                                <div className="mt-0.5 truncate font-medium text-[#141a4a]">
                                  {user.email}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Dropdown 2: My Orders (Fetched from User Firestore Profile) */}
                      <div className="overflow-hidden rounded-2xl border border-[#e3dfd3] bg-[#faf8f2]">
                        <button
                          type="button"
                          aria-expanded={isMyOrdersOpen}
                          onClick={() => {
                            const nextOpen = !isMyOrdersOpen;
                            setIsMyOrdersOpen(nextOpen);
                            if (nextOpen && user) {
                              void fetchProfileRecentOrders(user.uid);
                            }
                          }}
                          className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition hover:bg-[#f4f1e6]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#141a4a] text-[#f7d23a]">
                              <ShoppingBag className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#3a49c9]">
                                  My Orders
                                </span>
                                <span className="rounded-md bg-[#141a4a] px-1.5 py-0.5 text-[10px] font-bold text-[#f7d23a]">
                                  {profileRecentOrders.length}
                                </span>
                              </div>
                              <div className="truncate text-xs font-medium text-[#555977]">
                                {profileOrdersLoading
                                  ? 'Loading from your Firestore profile…'
                                  : 'Recent orders saved in your profile'}
                              </div>
                            </div>
                          </div>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-[#141a4a] transition-transform duration-200 ${
                              isMyOrdersOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {isMyOrdersOpen && (
                          <div className="space-y-2.5 border-t border-[#e3dfd3] bg-white p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                Recent Profile Orders
                              </span>
                              <button
                                type="button"
                                disabled={profileOrdersLoading}
                                onClick={() => user && void fetchProfileRecentOrders(user.uid)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#dcd8cc] bg-[#faf8f2] px-2 py-1 text-[10px] font-semibold text-[#141a4a] transition hover:bg-[#f1ede0] disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${profileOrdersLoading ? 'animate-spin' : ''}`}
                                />
                                Refresh
                              </button>
                            </div>

                            {profileOrdersError && (
                              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800">
                                {profileOrdersError}
                              </div>
                            )}

                            {profileOrdersLoading && profileRecentOrders.length === 0 ? (
                              <div className="flex items-center justify-center gap-2 py-4 text-xs text-[#555977]">
                                <Loader2 className="h-4 w-4 animate-spin text-[#141a4a]" />
                                Fetching orders from your profile…
                              </div>
                            ) : profileRecentOrders.length === 0 ? (
                              <div className="rounded-xl border border-[#eeece5] bg-[#faf8f2] p-3 text-center text-[11px] text-[#555977]">
                                No recent orders in your Firestore profile yet.
                              </div>
                            ) : (
                              <div className="max-h-56 space-y-2 overflow-y-auto pr-0.5">
                                {profileRecentOrders.map((order) => {
                                  const orderDate = new Date(
                                    order.updatedAt || order.createdAt
                                  ).toLocaleDateString(undefined, {
                                    month: 'short',
                                    day: 'numeric',
                                  });
                                  const statusLabel =
                                    order.status === 'quoted'
                                      ? 'QUOTED'
                                      : order.status === 'payment_started'
                                        ? 'PAYMENT STARTED'
                                        : order.status.toUpperCase();
                                  const statusCls =
                                    order.status === 'paid'
                                      ? 'bg-emerald-700 text-white'
                                      : order.status === 'quoted'
                                        ? 'bg-emerald-100 text-emerald-900'
                                        : order.status === 'payment_started'
                                          ? 'bg-amber-100 text-amber-900'
                                          : 'bg-[#f4f2eb] text-[#141a4a]';

                                  return (
                                    <button
                                      key={order.orderId}
                                      type="button"
                                      onClick={() => {
                                        setIsCustomerMenuOpen(false);
                                        setView('client-home');
                                        setExpandedOrderIds((prev) => ({
                                          ...prev,
                                          [order.orderId]: true,
                                        }));
                                      }}
                                      className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-[#e3dfd3] bg-[#faf8f2] px-3 py-2 text-left transition hover:border-[#141a4a] hover:bg-white"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="truncate text-xs font-semibold text-[#141a4a]">
                                          {order.businessName}
                                        </div>
                                        <div className="truncate text-[10px] text-[#555977]">
                                          {order.roomType}
                                          {order.selectedProductLine
                                            ? ` · ${order.selectedProductLine}`
                                            : ''}
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#555977]">
                                          <span>{orderDate}</span>
                                          {order.paymentReference && (
                                            <span className="font-mono font-semibold text-[#141a4a]">
                                              · {order.paymentReference}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      <div className="flex shrink-0 flex-col items-end gap-1">
                                        {typeof order.quotedPriceNgn === 'number' && (
                                          <span className="text-[11px] font-bold text-[#141a4a]">
                                            {formatNaira(order.quotedPriceNgn)}
                                          </span>
                                        )}
                                        <span
                                          className={`rounded-md px-1.5 py-0.5 text-[9px] font-semibold ${statusCls}`}
                                        >
                                          {statusLabel}
                                        </span>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Dropdown 3: Notifications (with Bell) */}
                      <div className="overflow-hidden rounded-2xl border border-[#e3dfd3] bg-[#faf8f2]">
                        <button
                          type="button"
                          aria-expanded={isNotificationDropdownOpen}
                          onClick={() => setIsNotificationDropdownOpen((prev) => !prev)}
                          className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition hover:bg-[#f4f1e6]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#141a4a] text-[#f7d23a]">
                              {pushActive ? (
                                <BellRing className="h-4 w-4" />
                              ) : (
                                <Bell className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#3a49c9]">
                                  Notifications
                                </span>
                                {prefsSaving && (
                                  <span className="text-[10px] font-medium text-[#555977]">
                                    Saving…
                                  </span>
                                )}
                                {!prefsSaving && prefsSavedBanner && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                    <CheckCircle2 className="h-3 w-3" />
                                    {prefsSavedBanner}
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-xs font-medium text-[#555977]">
                                {pushActive
                                  ? 'FCM push active · Alert preferences'
                                  : 'Device alerts & category preferences'}
                              </div>
                            </div>
                          </div>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-[#141a4a] transition-transform duration-200 ${
                              isNotificationDropdownOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {isNotificationDropdownOpen && (
                          <div className="space-y-3 border-t border-[#e3dfd3] bg-white p-3.5">
                            <div className="text-[11px] text-[#555977]">
                              {!pushSupported
                                ? 'Push alerts are not supported in this browser.'
                                : !pushActive && isEmbeddedIframeContext()
                                  ? 'Embedded preview frames block notification permissions — open in a full browser tab to enable push alerts.'
                                  : pushPermission === 'denied'
                                    ? 'Blocked in browser settings — allow notifications to receive FCM alerts.'
                                    : pushActive
                                      ? 'FCM push active on this device. Customize your categories below.'
                                      : 'Enable device push alerts and choose which updates you want to receive.'}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {!pushActive &&
                                isEmbeddedIframeContext() &&
                                typeof window !== 'undefined' && (
                                  <a
                                    href={window.location.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#141a4a] px-3 py-1.5 text-xs font-semibold text-[#f7d23a] hover:bg-[#232c75]"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    Open Full Tab
                                  </a>
                                )}
                              {pushActive && (
                                <button
                                  type="button"
                                  disabled={pushBusy}
                                  onClick={handleSendTestPush}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#141a4a] px-3 py-1.5 text-xs font-semibold text-[#f7d23a] hover:bg-[#232c75] disabled:opacity-50"
                                >
                                  {pushBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Send className="h-3.5 w-3.5" />
                                  )}
                                  Send Test Push
                                </button>
                              )}
                              {pushSupported && pushPermission !== 'denied' && (
                                <button
                                  type="button"
                                  disabled={pushBusy}
                                  onClick={
                                    pushActive
                                      ? handleDisablePushNotifications
                                      : handleEnablePushNotifications
                                  }
                                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                                    pushActive
                                      ? 'border border-[#dcd8cc] bg-white text-[#141a4a] hover:bg-[#f4f2eb]'
                                      : 'bg-[#141a4a] text-[#f7d23a] hover:bg-[#232c75]'
                                  }`}
                                >
                                  {pushBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : pushActive ? (
                                    <BellOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <BellRing className="h-3.5 w-3.5" />
                                  )}
                                  {pushBusy
                                    ? 'Updating…'
                                    : pushActive
                                      ? 'Pause Alerts'
                                      : 'Enable Push Alerts'}
                                </button>
                              )}
                            </div>

                            {pushStatusMsg && (
                              <p className="text-[11px] font-medium text-[#3a49c9]">
                                {pushStatusMsg}
                              </p>
                            )}

                            <div className="space-y-3">
                              <div className="space-y-2 rounded-xl border border-[#e3dfd3] bg-[#faf8f2] p-3">
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#3a49c9]">
                                  Order &amp; Quote Updates
                                </div>
                                <PreferenceToggleRow
                                  label="AI Previews & ₦ Quotes"
                                  description="Alerts when a store sends your staged room design and price quote."
                                  checked={notifPrefs.orderQuotes}
                                  disabled={prefsSaving}
                                  onToggle={() => handleToggleNotifPref('orderQuotes')}
                                />
                                <PreferenceToggleRow
                                  label="Request & Order Status"
                                  description="Alerts when a store reviews your scan or updates request progress."
                                  checked={notifPrefs.orderStatus}
                                  disabled={prefsSaving}
                                  onToggle={() => handleToggleNotifPref('orderStatus')}
                                />
                              </div>

                              <div className="space-y-2 rounded-xl border border-[#e3dfd3] bg-[#faf8f2] p-3">
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#3a49c9]">
                                  Promotional Updates
                                </div>
                                <PreferenceToggleRow
                                  label="Seasonal Offers & Deals"
                                  description="Curated discounts, store launches, and kitchenware bundle offers."
                                  checked={notifPrefs.promoOffers}
                                  disabled={prefsSaving}
                                  onToggle={() => handleToggleNotifPref('promoOffers')}
                                />
                                <PreferenceToggleRow
                                  label="Restocks & New Drops"
                                  description="Notifications when signature cookware or living collections restock."
                                  checked={notifPrefs.promoRestocks}
                                  disabled={prefsSaving}
                                  onToggle={() => handleToggleNotifPref('promoRestocks')}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <span className="rounded-lg bg-[#f4f2eb] px-2.5 py-0.5 text-[11px] font-semibold text-[#141a4a]">
                Accounts
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <button
                type="button"
                onClick={handleSignOutAll}
                className="inline-flex items-center gap-1 rounded-xl border border-[#dcd8cc] bg-white px-3 py-1.5 text-xs font-semibold text-[#555977] hover:text-red-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close portal"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#141a4a] text-white hover:bg-[#232c75]"
            >
              <X className="h-4 w-4" />
            </button>
            </div>
          </div>
        </div>

        <div className="mx-auto w-full max-w-4xl flex-1 p-4 pb-12 sm:p-7">
          {errorMsg && errorMsg.startsWith('AUTH_UNAUTHORIZED_DOMAIN:') ? (
            <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-[#141a4a]">
              <div className="font-semibold text-amber-950">
                Authorize this domain in Firebase Authentication
              </div>
              <p className="mt-1 leading-relaxed text-amber-900">
                Google Sign-In is blocked on external deployments (such as Vercel) until the hostname is added to Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains for project{' '}
                <strong>{FIREBASE_PROJECT_ID}</strong>.
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <code className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-[#141a4a]">
                  {typeof window !== 'undefined' ? window.location.hostname : ''}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && navigator.clipboard) {
                      navigator.clipboard.writeText(window.location.hostname).catch(() => {});
                      setCopiedDomain(true);
                      setTimeout(() => setCopiedDomain(false), 2000);
                    }
                  }}
                  className="rounded-lg border border-[#141a4a] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
                >
                  {copiedDomain ? 'Copied' : 'Copy Domain'}
                </button>
                <a
                  href={FIREBASE_AUTH_SETTINGS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-3 py-1 text-[11px] font-semibold text-[#f7d23a] hover:bg-[#232c75]"
                >
                  Open Firebase Authorized Domains <ArrowRight className="h-3 w-3" />
                </a>
              </div>
            </div>
          ) : (
            errorMsg && (
              <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
                {errorMsg}
              </div>
            )
          )}

          {/* VIEW 1: DUAL GOOGLE SIGN-IN OPTIONS (nuur Customer vs nuur Business) */}
          {view === 'choose' && (
            <div className="space-y-6">
              <div className="text-center">
                <h2 className="text-2xl font-semibold tracking-tight text-[#141a4a] sm:text-3xl">
                  Sign in with Google
                </h2>
                <p className="mt-1.5 text-sm text-[#555977]">
                  Choose whether you are scanning a home space as a customer or managing customer requests as a registered store.
                </p>
              </div>

              {user && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dcd8cc] bg-white px-4 py-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>
                      Currently signed in as <strong>{user.displayName || user.email}</strong> (
                      {accountType === 'business' ? 'noor-smart Business' : 'noor-smart Customer'})
                    </span>
                  </div>
                  {accountType === 'business' ? (
                    <button
                      type="button"
                      onClick={() => setView(businessProfile ? 'business-home' : 'business-form')}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-3 py-1.5 font-semibold text-[#f7d23a]"
                    >
                      Open Business Home <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setView('client-home')}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-3 py-1.5 font-semibold text-white"
                    >
                      Continue as Customer <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              <div className="grid gap-5 md:grid-cols-2">
                {/* Option 1: noor-smart Customer */}
                <div className="flex flex-col justify-between rounded-3xl border border-[#dcd8cc] bg-white p-6 shadow-sm transition hover:border-[#141a4a]">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f4f2eb] text-[#141a4a]">
                        <UserCheck className="h-6 w-6" />
                      </div>
                      <span className="rounded-lg bg-[#f4f2eb] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                        For Customers
                      </span>
                    </div>
                    <h3 className="mt-4 text-2xl font-semibold text-[#141a4a]">noor-smart</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#555977]">
                      Capture your kitchen or living room using the Smart Camera, verify AI measurements, and select a store from Registered Stores to receive AI room previews &amp; Nigerian Naira (₦) quotes.
                    </p>
                    <ul className="mt-4 space-y-2 text-xs text-[#141a4a]">
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Save room scans &amp; measurements securely
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Browse &amp; pick Registered Stores after capture
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={authBusy !== null}
                    onClick={() => handleGoogleSignInOption('client')}
                    className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141a4a] px-5 py-3.5 text-xs font-semibold text-white transition hover:bg-[#232c75] disabled:opacity-50"
                  >
                    <GoogleMark />
                    {authBusy === 'client' ? 'Signing in…' : 'Continue with Google as noor-smart Customer'}
                  </button>
                </div>

                {/* Option 2: noor-smart Business */}
                <div className="flex flex-col justify-between rounded-3xl border-2 border-[#141a4a] bg-[#141a4a] p-6 text-white shadow-lg">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f7d23a] text-[#141a4a]">
                        <Store className="h-6 w-6" />
                      </div>
                      <span className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#f7d23a]">
                        For Stores &amp; Businesses
                      </span>
                    </div>
                    <h3 className="mt-4 text-2xl font-semibold text-white">
                      noor-smart <span className="text-[#f7d23a]">Business</span>
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-white/80">
                      Sign in with Google, register your store profile to appear inside Registered Stores, upload items from your Gallery, generate AI room previews for Customers, and quote in Naira (₦).
                    </p>
                    <ul className="mt-4 space-y-2 text-xs text-white/90">
                      <li className="flex items-center gap-2">
                        <Sparkles className="h-3.5 w-3.5 text-[#f7d23a]" />
                        Appear in Registered Stores right after customer scans
                      </li>
                      <li className="flex items-center gap-2">
                        <Bell className="h-3.5 w-3.5 text-[#f7d23a]" />
                        Stage your Gallery items into Customer spaces with AI &amp; quote in ₦
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={authBusy !== null}
                    onClick={() => handleGoogleSignInOption('business')}
                    className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#f7d23a] px-5 py-3.5 text-xs font-semibold text-[#141a4a] transition hover:bg-[#eab32e] disabled:opacity-50"
                  >
                    <GoogleMark />
                    {authBusy === 'business'
                      ? 'Opening Business Portal…'
                      : 'Continue with Google as noor-smart Business'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2: CUSTOMER ORDERS HOME (Settings moved to upper-left Customer dropdown) */}
          {view === 'client-home' && user && (
            <div
              className={`mx-auto max-w-2xl space-y-4 ${
                isCustomerMenuOpen ? 'min-h-[380px]' : ''
              }`}
            >
              <input
                ref={avatarFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleAvatarFileChange}
              />

              {/* Customer Orders & Incoming Business AI Visualizations + Naira Quotes */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div>
                    <h4 className="text-base font-semibold text-[#141a4a]">
                      Your Orders &amp; Store Quotes ({customerRequests.length})
                    </h4>
                    <span className="text-[11px] font-semibold text-[#3a49c9]">
                      Nigerian Naira (₦)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      const fab = document.getElementById('smart-cam-fab');
                      if (fab) fab.click();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#141a4a] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#232c75]"
                  >
                    <Camera className="h-3.5 w-3.5 text-[#f7d23a]" />
                    New Room Scan
                  </button>
                </div>

                {customerRequests.length === 0 ? (
                  <div className="rounded-2xl border border-[#e3dfd3] bg-white p-6 text-center">
                    <p className="text-xs leading-relaxed text-[#555977]">
                      No orders or store requests yet. Scan a room with Smart Camera and select a Registered Store to receive an AI-staged visualization and price quote in ₦.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        const fab = document.getElementById('smart-cam-fab');
                        if (fab) fab.click();
                      }}
                      className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#141a4a] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#232c75]"
                    >
                      <Camera className="h-4 w-4 text-[#f7d23a]" />
                      Open Smart Camera
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {customerRequests.map((req) => {
                      const isExpanded = Boolean(expandedOrderIds[req.requestId]);
                      const matchedStore = registeredBusinesses.find(
                        (b) => b.businessId === req.businessId
                      );
                      const storeAvg = matchedStore?.averageRating || 0;
                      const storeRatingsCount = matchedStore?.ratingCount || 0;
                      const hasQuote =
                        Boolean(req.generatedDesignImageUrl) || typeof req.quotedPriceNgn === 'number';
                      const myExistingRating = myRatingsMap[req.businessId];
                      const activeStarScore =
                        ratingHoverMap[req.businessId] ??
                        ratingDraftScore[req.businessId] ??
                        myExistingRating?.rating ??
                        0;
                      const activeReviewDraft =
                        ratingDraftText[req.businessId] ?? myExistingRating?.review ?? '';
                      const selectedPayMethod: PaymentMethod =
                        paymentMethodByReq[req.requestId] || req.paymentMethod || 'bank_transfer';
                      const isBusy = orderActionBusyId === req.requestId;
                      const isProceedOpen = proceedOrderId === req.requestId;

                      const statusBadge =
                        req.status === 'paid'
                          ? { label: 'PAID', cls: 'bg-emerald-700 text-white' }
                          : req.status === 'payment_started'
                            ? {
                                label:
                                  req.paymentStatus === 'proof_submitted'
                                    ? 'PAYMENT SENT'
                                    : 'PAYMENT STARTED',
                                cls: 'bg-amber-100 text-amber-900',
                              }
                            : req.status === 'accepted'
                              ? { label: 'ACCEPTED', cls: 'bg-blue-100 text-blue-900' }
                              : req.status === 'quoted'
                                ? { label: 'QUOTED IN ₦', cls: 'bg-emerald-100 text-emerald-900' }
                                : req.status === 'reviewed'
                                  ? { label: 'REVIEWED', cls: 'bg-indigo-50 text-[#141a4a]' }
                                  : req.status === 'archived'
                                    ? { label: 'ARCHIVED', cls: 'bg-slate-100 text-slate-600' }
                                    : { label: 'NEW', cls: 'bg-[#f4f2eb] text-[#141a4a]' };

                      return (
                        <div
                          key={req.requestId}
                          className={`overflow-hidden rounded-2xl border bg-white transition ${
                            isExpanded
                              ? 'border-[#141a4a] shadow-md'
                              : 'border-[#e3dfd3] hover:border-[#141a4a]/40'
                          }`}
                        >
                          {/* Collapsible Store Header Toggle */}
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedOrderIds((prev) => ({
                                ...prev,
                                [req.requestId]: !prev[req.requestId],
                              }))
                            }
                            className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-[#faf8f2]/70 sm:px-5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-semibold text-[#141a4a]">
                                  {req.businessName}
                                </span>
                                {storeRatingsCount > 0 ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-[#faf8f2] px-1.5 py-0.5 text-[10px] font-semibold text-[#141a4a]">
                                    <Star className="h-3 w-3 fill-[#eab32e] text-[#eab32e]" />
                                    {storeAvg.toFixed(1)} ({storeRatingsCount})
                                  </span>
                                ) : (
                                  <span className="rounded-md bg-[#faf8f2] px-1.5 py-0.5 text-[10px] font-medium text-[#555977]">
                                    {matchedStore?.city || 'Registered Store'}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[#555977]">
                                {req.roomType} · {req.lengthM.toFixed(2)}m &times; {req.widthM.toFixed(2)}m ({req.floorAreaSqM.toFixed(2)} m&sup2;)
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              {typeof req.quotedPriceNgn === 'number' && (
                                <span className="rounded-lg bg-[#141a4a] px-2.5 py-1 text-xs font-bold text-[#f7d23a]">
                                  {formatNaira(req.quotedPriceNgn)}
                                </span>
                              )}
                              <span
                                className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold ${statusBadge.cls}`}
                              >
                                {statusBadge.label}
                              </span>
                              <ChevronDown
                                className={`h-4 w-4 text-[#141a4a] transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </div>
                          </button>

                          {/* Collapsible Store Info, Design Images, Proceed & Payment Dropdown Body */}
                          {isExpanded && (
                            <div className="space-y-4 border-t border-[#eeece5] bg-[#faf8f2]/45 p-4 sm:p-5">
                              {/* Store Details & Rating Strip */}
                              <div className="rounded-xl border border-[#e3dfd3] bg-white p-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#3a49c9]">
                                      Store Information
                                    </div>
                                    <div className="mt-0.5 text-xs font-semibold text-[#141a4a]">
                                      {req.businessName}
                                      {matchedStore?.category ? ` · ${matchedStore.category}` : ''}
                                    </div>
                                  </div>
                                  {storeRatingsCount > 0 && (
                                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-2 py-0.5 text-[11px] font-semibold text-[#f7d23a]">
                                      <Star className="h-3 w-3 fill-[#f7d23a] text-[#f7d23a]" />
                                      {storeAvg.toFixed(1)} · {storeRatingsCount} review
                                      {storeRatingsCount === 1 ? '' : 's'}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#555977]">
                                  {matchedStore?.city && (
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="h-3 w-3 text-[#141a4a]" />
                                      {matchedStore.city}
                                    </span>
                                  )}
                                  {matchedStore?.phone && (
                                    <span className="inline-flex items-center gap-1">
                                      <Phone className="h-3 w-3 text-[#141a4a]" />
                                      {matchedStore.phone}
                                    </span>
                                  )}
                                  {matchedStore?.contactEmail && (
                                    <span className="inline-flex items-center gap-1">
                                      <Mail className="h-3 w-3 text-[#141a4a]" />
                                      {matchedStore.contactEmail}
                                    </span>
                                  )}
                                </div>
                                {matchedStore?.description && (
                                  <p className="mt-1.5 text-[11px] leading-relaxed text-[#555977]">
                                    {matchedStore.description}
                                  </p>
                                )}
                              </div>

                              {/* Design Visualization & Quoted Items */}
                              {hasQuote ? (
                                <div className="space-y-3 rounded-xl border border-[#e3dfd3] bg-white p-3.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#141a4a]">
                                      <Sparkles className="h-3.5 w-3.5 text-[#eab32e]" />
                                      Store Design of Your Space
                                    </span>
                                    {typeof req.quotedPriceNgn === 'number' && (
                                      <span className="rounded-xl bg-[#141a4a] px-3 py-1 text-sm font-bold text-[#f7d23a]">
                                        {formatNaira(req.quotedPriceNgn)}
                                      </span>
                                    )}
                                  </div>

                                  {req.generatedDesignImageUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setZoomedPhoto({
                                          areaLabel: `${req.businessName} · Design (${formatNaira(req.quotedPriceNgn)})`,
                                          dataUrl: req.generatedDesignImageUrl!,
                                        })
                                      }
                                      className="block w-full overflow-hidden rounded-xl border border-[#e3dfd3]"
                                    >
                                      <img
                                        src={req.generatedDesignImageUrl}
                                        alt={`Staged ${req.roomType} Design`}
                                        className="max-h-64 w-full object-cover"
                                      />
                                    </button>
                                  )}

                                  {req.materialPreviews && req.materialPreviews.length > 0 && (
                                    <div>
                                      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                        Included Store Items
                                      </div>
                                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                        {req.materialPreviews.map((m, idx) => (
                                          <button
                                            key={`${req.requestId}_mat_${idx}`}
                                            type="button"
                                            onClick={() =>
                                              setZoomedPhoto({
                                                areaLabel: `${req.businessName} · ${m.label}`,
                                                dataUrl: m.dataUrl,
                                              })
                                            }
                                            className="overflow-hidden rounded-lg border border-[#e3dfd3] bg-[#faf8f2] text-left"
                                          >
                                            <img
                                              src={m.dataUrl}
                                              alt={m.label}
                                              className="h-14 w-full object-cover"
                                            />
                                            <div className="truncate px-1.5 py-1 text-[10px] font-semibold text-[#141a4a]">
                                              {m.label}
                                            </div>
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  {req.businessQuoteNotes && (
                                    <div className="rounded-lg bg-[#faf8f2] px-3 py-2 text-xs text-[#555977]">
                                      <span className="font-semibold text-[#141a4a]">Store Note: </span>
                                      {req.businessQuoteNotes}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="space-y-2.5 rounded-xl border border-[#e3dfd3] bg-white p-3.5">
                                  <div className="text-xs font-semibold text-[#141a4a]">
                                    Waiting for {req.businessName} Design &amp; Quote
                                  </div>
                                  <p className="text-[11px] text-[#555977]">
                                    Requested Line: <strong>{req.selectedProductLine}</strong>. Once the store sends your staged room Design and ₦ quote, you can review images, respond back, and proceed to payment right here.
                                  </p>
                                  {req.photoPreviews && req.photoPreviews.length > 0 && (
                                    <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
                                      {req.photoPreviews.map((p, idx) => (
                                        <button
                                          key={`${req.requestId}_cp_${idx}`}
                                          type="button"
                                          onClick={() => setZoomedPhoto(p)}
                                          className="overflow-hidden rounded-lg border border-[#e3dfd3] bg-[#faf8f2] text-left"
                                        >
                                          <img
                                            src={p.dataUrl}
                                            alt={p.areaLabel}
                                            className="h-14 w-full object-cover"
                                          />
                                          <div className="truncate px-1.5 py-1 text-[10px] font-semibold text-[#141a4a]">
                                            {p.areaLabel}
                                          </div>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Customer Previous Response Banner */}
                              {req.customerReply && (
                                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-[#141a4a]">
                                  <span className="font-semibold">Your Last Response: </span>
                                  {req.customerReply}
                                </div>
                              )}

                              {/* Feedback Banner */}
                              {orderFeedbackByReq[req.requestId] && (
                                <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                                  {orderFeedbackByReq[req.requestId]}
                                </div>
                              )}

                              {/* Respond Back & Proceed to Payment Controls (when Quoted or Accepted) */}
                              {(req.status === 'quoted' || req.status === 'accepted') && (
                                <div className="space-y-3 rounded-xl border border-[#141a4a]/20 bg-white p-3.5">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-[#141a4a]">
                                    <MessageSquare className="h-3.5 w-3.5 text-[#3a49c9]" />
                                    Prefer this Design &amp; Quote? Respond or Proceed to Payment
                                  </div>

                                  <textarea
                                    rows={2}
                                    maxLength={500}
                                    value={replyDrafts[req.requestId] || ''}
                                    onChange={(e) =>
                                      setReplyDrafts((prev) => ({
                                        ...prev,
                                        [req.requestId]: e.target.value,
                                      }))
                                    }
                                    placeholder="Reply to store (e.g. I love this design, please confirm delivery date or adjust finish)"
                                    className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3 py-2 text-xs text-[#141a4a] outline-none focus:border-[#141a4a]"
                                  />

                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        setProceedOrderId((cur) =>
                                          cur === req.requestId ? null : req.requestId
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-50"
                                    >
                                      <CreditCard className="h-3.5 w-3.5" />
                                      {isProceedOpen
                                        ? 'Hide Payment Options'
                                        : 'Proceed & Start Payment'}
                                    </button>

                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        handleCustomerRespondToQuote(req, 'changes_requested')
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#141a4a] bg-white px-3.5 py-2 text-xs font-semibold text-[#141a4a] transition hover:bg-[#f4f2eb] disabled:opacity-50"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Send className="h-3.5 w-3.5" />
                                      )}
                                      Respond Back to Store
                                    </button>
                                  </div>

                                  {isProceedOpen && (
                                    <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-xs font-semibold text-[#141a4a]">
                                          Select Payment Method
                                        </span>
                                        {typeof req.quotedPriceNgn === 'number' && (
                                          <span className="text-xs font-bold text-emerald-900">
                                            Total: {formatNaira(req.quotedPriceNgn)}
                                          </span>
                                        )}
                                      </div>

                                      <div className="grid gap-2 sm:grid-cols-3">
                                        {(
                                          [
                                            { id: 'bank_transfer', label: 'Bank Transfer (₦)' },
                                            { id: 'card', label: 'Card Payment' },
                                            {
                                              id: 'pay_on_delivery',
                                              label: 'Deposit / Pay on Delivery',
                                            },
                                          ] as const
                                        ).map((pm) => {
                                          const active = selectedPayMethod === pm.id;
                                          return (
                                            <button
                                              key={pm.id}
                                              type="button"
                                              onClick={() =>
                                                setPaymentMethodByReq((prev) => ({
                                                  ...prev,
                                                  [req.requestId]: pm.id,
                                                }))
                                              }
                                              className={`rounded-xl border px-3 py-2 text-left text-[11px] font-semibold transition ${
                                                active
                                                  ? 'border-[#141a4a] bg-[#141a4a] text-[#f7d23a]'
                                                  : 'border-[#dcd8cc] bg-white text-[#141a4a] hover:border-[#141a4a]/40'
                                              }`}
                                            >
                                              {pm.label}
                                            </button>
                                          );
                                        })}
                                      </div>

                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleStartCustomerPaymentProcess(req)}
                                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#141a4a] px-4 py-2.5 text-xs font-semibold text-[#f7d23a] transition hover:bg-[#232c75] disabled:opacity-50"
                                      >
                                        {isBusy ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <ArrowRight className="h-3.5 w-3.5" />
                                        )}
                                        Confirm Design &amp; Start Payment Process
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Active Payment Process Status & Proof Submission */}
                              {req.status === 'payment_started' && (
                                <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50/75 p-3.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                                      <CreditCard className="h-4 w-4 text-amber-800" />
                                      Payment Process Active
                                    </span>
                                    {req.paymentReference && (
                                      <span className="rounded-lg bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#141a4a]">
                                        Ref: {req.paymentReference}
                                      </span>
                                    )}
                                  </div>

                                  <div className="grid gap-2 text-xs text-[#141a4a] sm:grid-cols-2">
                                    <div>
                                      <span className="text-[#555977]">Amount: </span>
                                      <strong>
                                        {formatNaira(req.paymentAmountNgn ?? req.quotedPriceNgn)}
                                      </strong>
                                    </div>
                                    <div>
                                      <span className="text-[#555977]">Method: </span>
                                      <strong>
                                        {req.paymentMethod === 'card'
                                          ? 'Card Payment'
                                          : req.paymentMethod === 'pay_on_delivery'
                                            ? 'Deposit / Pay on Delivery'
                                            : 'Bank Transfer (₦)'}
                                      </strong>
                                    </div>
                                  </div>

                                  {(matchedStore?.phone || matchedStore?.contactEmail) && (
                                    <div className="rounded-lg bg-white/90 px-3 py-2 text-[11px] text-[#555977]">
                                      Coordinate payment with{' '}
                                      <strong className="text-[#141a4a]">{req.businessName}</strong>:
                                      {matchedStore?.phone ? ` ${matchedStore.phone}` : ''}
                                      {matchedStore?.phone && matchedStore?.contactEmail
                                        ? ' · '
                                        : ' '}
                                      {matchedStore?.contactEmail || ''}
                                    </div>
                                  )}

                                  {req.paymentStatus === 'proof_submitted' ? (
                                    <div className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-950">
                                      <Clock className="h-3.5 w-3.5" />
                                      Payment sent — awaiting confirmation from {req.businessName}.
                                    </div>
                                  ) : (
                                    <div className="space-y-2">
                                      <input
                                        type="text"
                                        maxLength={200}
                                        value={replyDrafts[req.requestId] || ''}
                                        onChange={(e) =>
                                          setReplyDrafts((prev) => ({
                                            ...prev,
                                            [req.requestId]: e.target.value,
                                          }))
                                        }
                                        placeholder="Optional transfer reference or note for store"
                                        className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs text-[#141a4a] outline-none focus:border-[#141a4a]"
                                      />
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleCustomerMarkPaymentSent(req)}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#141a4a] px-4 py-2 text-xs font-semibold text-[#f7d23a] transition hover:bg-[#232c75] disabled:opacity-50"
                                      >
                                        {isBusy ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <CheckCircle2 className="h-3.5 w-3.5" />
                                        )}
                                        Notify Store: Payment Sent
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Paid Receipt */}
                              {req.status === 'paid' && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs text-emerald-950">
                                  <div className="flex items-center gap-2 font-semibold">
                                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                                    Payment Confirmed ·{' '}
                                    {formatNaira(req.paymentAmountNgn ?? req.quotedPriceNgn)}
                                  </div>
                                  {req.paymentReference && (
                                    <span className="font-mono text-[11px] font-semibold">
                                      Ref: {req.paymentReference}
                                    </span>
                                  )}
                                </div>
                              )}

                              {/* Customer Store Rating Submission */}
                              <div className="space-y-2.5 rounded-xl border border-[#e3dfd3] bg-white p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <div className="text-xs font-semibold text-[#141a4a]">
                                      Rate {req.businessName}
                                    </div>
                                    <div className="text-[11px] text-[#555977]">
                                      Help other customers select top-rated Registered Stores
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    {[1, 2, 3, 4, 5].map((starVal) => {
                                      const filled = starVal <= activeStarScore;
                                      return (
                                        <button
                                          key={starVal}
                                          type="button"
                                          aria-label={`Rate ${starVal} star${starVal === 1 ? '' : 's'}`}
                                          onMouseEnter={() =>
                                            setRatingHoverMap((prev) => ({
                                              ...prev,
                                              [req.businessId]: starVal,
                                            }))
                                          }
                                          onMouseLeave={() =>
                                            setRatingHoverMap((prev) => {
                                              const next = { ...prev };
                                              delete next[req.businessId];
                                              return next;
                                            })
                                          }
                                          onClick={() =>
                                            setRatingDraftScore((prev) => ({
                                              ...prev,
                                              [req.businessId]: starVal,
                                            }))
                                          }
                                          className="rounded-md p-1 transition hover:scale-110"
                                        >
                                          <Star
                                            className={`h-4 w-4 ${
                                              filled
                                                ? 'fill-[#eab32e] text-[#eab32e]'
                                                : 'text-[#c9c3b4]'
                                            }`}
                                          />
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                <div className="flex flex-col gap-2 sm:flex-row">
                                  <input
                                    type="text"
                                    maxLength={240}
                                    value={activeReviewDraft}
                                    onChange={(e) =>
                                      setRatingDraftText((prev) => ({
                                        ...prev,
                                        [req.businessId]: e.target.value,
                                      }))
                                    }
                                    placeholder="Share quick feedback on Design, pricing, or response speed (optional)"
                                    className="flex-1 rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3 py-1.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a]"
                                  />
                                  <button
                                    type="button"
                                    disabled={ratingBusyBizId === req.businessId}
                                    onClick={() => handleSubmitCustomerRating(req)}
                                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#141a4a] px-3.5 py-1.5 text-xs font-semibold text-[#f7d23a] transition hover:bg-[#232c75] disabled:opacity-50"
                                  >
                                    {ratingBusyBizId === req.businessId ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Star className="h-3.5 w-3.5" />
                                    )}
                                    {myExistingRating ? 'Update Rating' : 'Submit Rating'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIEW 3: BUSINESS REGISTRATION FORM */}
          {view === 'business-form' && user && (
            <div className="mx-auto max-w-2xl rounded-3xl border border-[#e3dfd3] bg-white p-6 shadow-sm sm:p-8">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#141a4a] text-[#f7d23a]">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#3a49c9]">
                    noor-smart Business Onboarding
                  </span>
                  <h2 className="text-xl font-semibold text-[#141a4a]">
                    {businessProfile ? 'Update Store Profile' : 'Register Your Store on noor-smart'}
                  </h2>
                </div>
              </div>

              <p className="mt-2 text-xs text-[#555977]">
                Complete this form so customers who capture room scans can select your store from Registered Stores and appear directly on your Home noor-smart cards.
              </p>

              <form onSubmit={handleSaveBusinessForm} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                      Store / Business Name *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      placeholder="e.g., Nord Studio Kitchens"
                      value={bizName}
                      onChange={(e) => setBizName(e.target.value)}
                      className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                      Specialty Category *
                    </label>
                    <select
                      value={bizCategory}
                      onChange={(e) => setBizCategory(e.target.value as BusinessCategory)}
                      className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                    >
                      {BUSINESS_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                      City / Showroom Location *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      placeholder="e.g., Stockholm / London / Dubai"
                      value={bizCity}
                      onChange={(e) => setBizCity(e.target.value)}
                      className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                      Contact Phone
                    </label>
                    <input
                      type="tel"
                      maxLength={40}
                      placeholder="+46 8 555 0192"
                      value={bizPhone}
                      onChange={(e) => setBizPhone(e.target.value)}
                      className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                    Store Contact Email *
                  </label>
                  <input
                    type="email"
                    required
                    maxLength={320}
                    value={bizEmail}
                    onChange={(e) => setBizEmail(e.target.value)}
                    className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141a4a]">
                    Services & Architectural Specialties
                  </label>
                  <textarea
                    rows={3}
                    maxLength={600}
                    placeholder="Custom modular cabinetry, noor-smart™ cookware packages, living room acoustic installations..."
                    value={bizDesc}
                    onChange={(e) => setBizDesc(e.target.value)}
                    className="w-full rounded-xl border border-[#dcd8cc] bg-[#faf8f2] px-3.5 py-2.5 text-xs text-[#141a4a] outline-none focus:border-[#141a4a] focus:bg-white"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                  {businessProfile && (
                    <button
                      type="button"
                      onClick={() => setView('business-home')}
                      className="rounded-xl border border-[#dcd8cc] px-4 py-2.5 text-xs font-semibold text-[#555977]"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={formBusy}
                    className="rounded-2xl bg-[#141a4a] px-6 py-3 text-xs font-semibold text-[#f7d23a] shadow-md hover:bg-[#232c75] disabled:opacity-50"
                  >
                    {formBusy
                      ? 'Saving Store Profile…'
                      : businessProfile
                        ? 'Save & Return to Business Home'
                        : 'Complete Registration & Open Business Home'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* VIEW 4: NUUR BUSINESS HOME PAGE WITH NOTIFICATION CARD STACKS */}
          {view === 'business-home' && user && businessProfile && (
            <div className="space-y-6">
              {/* Store Hero Header */}
              <div className="rounded-3xl bg-[#141a4a] p-5 text-white shadow-lg sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f7d23a] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                        <Store className="h-3.5 w-3.5" />
                        Registered Store Active
                      </span>
                      {unreadNewCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                          <Bell className="h-3.5 w-3.5 animate-pulse" />
                          {unreadNewCount} New Customer {unreadNewCount === 1 ? 'Notification' : 'Notifications'}
                        </span>
                      )}
                    </div>

                    <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
                      {businessProfile.businessName}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/75">
                      <span>{businessProfile.category}</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-[#f7d23a]" />
                        {businessProfile.city}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5 text-[#f7d23a]" />
                        {businessProfile.contactEmail}
                      </span>
                      {businessProfile.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-[#f7d23a]" />
                          {businessProfile.phone}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      populateFormFromBusiness(businessProfile, user);
                      setView('business-form');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#f7d23a]" />
                    Edit Store Form
                  </button>
                </div>

                {/* Business Push Notifications Bar */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5">
                  <div className="flex items-center gap-2.5">
                    {pushActive ? (
                      <BellRing className="h-4 w-4 text-[#f7d23a]" />
                    ) : (
                      <Bell className="h-4 w-4 text-white/80" />
                    )}
                    <div className="text-xs text-white/90">
                      <span className="font-semibold text-white">Store Push Notifications: </span>
                      {!pushSupported
                        ? 'Not supported in this browser.'
                        : !pushActive && isEmbeddedIframeContext()
                          ? 'Embedded preview frames block notification permissions — open in a full browser tab to enable push alerts.'
                          : pushPermission === 'denied'
                            ? 'Blocked in browser settings — allow notifications for instant lead alerts.'
                            : pushActive
                              ? 'Active on this device for incoming customer room scans.'
                              : 'Enable alerts to get notified immediately when customers send room scans.'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!pushActive && isEmbeddedIframeContext() && typeof window !== 'undefined' && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#f7d23a] px-3 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eab32e]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Full Tab
                      </a>
                    )}
                    {pushActive && (
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={handleSendTestPush}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#f7d23a] px-3 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eab32e] disabled:opacity-50"
                      >
                        {pushBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Send Test Push
                      </button>
                    )}
                    {pushSupported && pushPermission !== 'denied' && (
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={
                          pushActive ? handleDisablePushNotifications : handleEnablePushNotifications
                        }
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                          pushActive
                            ? 'border border-white/25 bg-white/10 text-white hover:bg-white/20'
                            : 'bg-[#f7d23a] text-[#141a4a] hover:bg-[#eab32e]'
                        }`}
                      >
                        {pushBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : pushActive ? (
                          <BellOff className="h-3.5 w-3.5" />
                        ) : (
                          <BellRing className="h-3.5 w-3.5" />
                        )}
                        {pushBusy
                          ? 'Updating…'
                          : pushActive
                            ? 'Pause Alerts'
                            : 'Enable Push Alerts'}
                      </button>
                    )}
                  </div>
                </div>
                {pushStatusMsg && (
                  <p className="mt-2 text-[11px] font-medium text-[#f7d23a]">{pushStatusMsg}</p>
                )}
              </div>

              {/* Notification Deck Filter & Navigation Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 rounded-2xl border border-[#e3dfd3] bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setDeckFilter('active')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      deckFilter === 'active'
                        ? 'bg-[#141a4a] text-[#f7d23a]'
                        : 'text-[#555977] hover:text-[#141a4a]'
                    }`}
                  >
                    noor-smart Cards ({requests.filter((r) => r.status !== 'archived').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeckFilter('new')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      deckFilter === 'new'
                        ? 'bg-[#141a4a] text-[#f7d23a]'
                        : 'text-[#555977] hover:text-[#141a4a]'
                    }`}
                  >
                    New Alerts ({unreadNewCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeckFilter('archived')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      deckFilter === 'archived'
                        ? 'bg-[#141a4a] text-[#f7d23a]'
                        : 'text-[#555977] hover:text-[#141a4a]'
                    }`}
                  >
                    Archived ({requests.filter((r) => r.status === 'archived').length})
                  </button>
                </div>

                {filteredRequests.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#555977]">
                      Card {safeStackIndex + 1} of {filteredRequests.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCycleCard(-1)}
                      disabled={filteredRequests.length <= 1}
                      aria-label="Previous customer card"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#dcd8cc] bg-white text-[#141a4a] hover:bg-[#f4f2eb] disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCycleCard(1)}
                      disabled={filteredRequests.length <= 1}
                      aria-label="Next customer card"
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#dcd8cc] bg-white text-[#141a4a] hover:bg-[#f4f2eb] disabled:opacity-40"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* INTERACTIVE CARD STACK OF CUSTOMER REQUEST NOTIFICATIONS */}
              {filteredRequests.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-[#cbc5b6] bg-white p-10 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f4f2eb] text-[#141a4a]">
                    <Layers className="h-7 w-7" />
                  </div>
                  <h3 className="mt-4 text-lg font-semibold text-[#141a4a]">
                    {deckFilter === 'archived'
                      ? 'No Archived Request Cards'
                      : 'Waiting for Customer Room Scan Requests'}
                  </h3>
                  <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#555977]">
                    {businessProfile.businessName} is live inside Registered Stores. Whenever a customer scans their room with the Smart Camera and selects your store, their notification card will appear right here on your noor-smart feed.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Layered Card Stack Container */}
                  <div
                    className="relative mx-auto max-w-2xl"
                    style={{
                      paddingBottom: `${Math.max(0, visibleStackCards.length - 1) * 18}px`,
                    }}
                  >
                    {visibleStackCards
                      .slice()
                      .reverse()
                      .map((req, revIdx) => {
                        const offset = visibleStackCards.length - 1 - revIdx;
                        const isFront = offset === 0;
                        const translateY = offset * 14;
                        const scale = 1 - offset * 0.035;
                        const createdDate = new Date(req.createdAt).toLocaleString(undefined, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        });

                        return (
                          <div
                            key={req.requestId}
                            onClick={() => {
                              if (!isFront) handleCycleCard(1);
                            }}
                            style={{
                              transform: `translateY(${translateY}px) scale(${scale})`,
                              zIndex: 20 - offset,
                              opacity: isFront ? 1 : Math.max(0.55, 0.92 - offset * 0.16),
                            }}
                            className={`${
                              isFront ? 'relative' : 'pointer-events-auto absolute inset-x-0 top-0 cursor-pointer'
                            } rounded-3xl border-2 bg-white p-5 shadow-xl transition-all duration-300 sm:p-6 ${
                              req.status === 'new'
                                ? 'border-[#141a4a]'
                                : 'border-[#dcd8cc]'
                            }`}
                          >
                            {/* Card Header: Notification Badge + Timestamp */}
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex items-center gap-2">
                                {req.status === 'new' ? (
                                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f7d23a] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                                    <Bell className="h-3.5 w-3.5" /> NEW CUSTOMER REQUEST
                                  </span>
                                ) : req.status === 'paid' ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> PAID
                                    {typeof req.quotedPriceNgn === 'number'
                                      ? ` · ${formatNaira(req.quotedPriceNgn)}`
                                      : ''}
                                  </span>
                                ) : req.status === 'payment_started' ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                                    <CreditCard className="h-3.5 w-3.5" />
                                    {req.paymentStatus === 'proof_submitted'
                                      ? 'PAYMENT SENT · VERIFY'
                                      : 'PAYMENT STARTED'}
                                    {typeof req.quotedPriceNgn === 'number'
                                      ? ` · ${formatNaira(req.quotedPriceNgn)}`
                                      : ''}
                                  </span>
                                ) : req.status === 'accepted' ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-blue-100 px-2.5 py-1 text-[11px] font-semibold text-blue-900">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> CUSTOMER ACCEPTED
                                  </span>
                                ) : req.status === 'quoted' ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-900">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> QUOTED
                                    {typeof req.quotedPriceNgn === 'number'
                                      ? ` · ${formatNaira(req.quotedPriceNgn)}`
                                      : ''}
                                  </span>
                                ) : req.status === 'reviewed' ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                                    REVIEWED
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                                    ARCHIVED
                                  </span>
                                )}

                                <span className="rounded-lg bg-[#f4f2eb] px-2.5 py-1 text-[11px] font-semibold text-[#141a4a]">
                                  {req.roomType}
                                </span>
                              </div>

                              <span className="inline-flex items-center gap-1 text-[11px] text-[#555977]">
                                <Clock className="h-3 w-3" /> {createdDate}
                              </span>
                            </div>

                            {/* Customer Info & Selected Package */}
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#eeece5] pt-3">
                              <div>
                                <div className="text-sm font-semibold text-[#141a4a]">
                                  {normalizeCustomerName(req.clientName)}
                                </div>
                                <div className="text-xs text-[#555977]">{req.clientEmail}</div>
                              </div>
                              <div className="text-right">
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9a6b06]">
                                  Requested Line
                                </div>
                                <div className="text-xs font-semibold text-[#141a4a]">
                                  {req.selectedProductLine}
                                </div>
                              </div>
                            </div>

                            {/* Scanned Room Measurements */}
                            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                              <div className="rounded-xl bg-[#faf8f2] p-2.5">
                                <div className="text-[10px] text-[#555977]">Length</div>
                                <div className="mt-0.5 text-sm font-semibold text-[#141a4a]">
                                  {req.lengthM.toFixed(2)} m
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#faf8f2] p-2.5">
                                <div className="text-[10px] text-[#555977]">Width</div>
                                <div className="mt-0.5 text-sm font-semibold text-[#141a4a]">
                                  {req.widthM.toFixed(2)} m
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#faf8f2] p-2.5">
                                <div className="text-[10px] text-[#555977]">Ceiling</div>
                                <div className="mt-0.5 text-sm font-semibold text-[#141a4a]">
                                  {req.ceilingHeightM.toFixed(2)} m
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#141a4a] p-2.5 text-white">
                                <div className="text-[10px] text-white/75">Floor Area</div>
                                <div className="mt-0.5 text-sm font-semibold text-[#f7d23a]">
                                  {req.floorAreaSqM.toFixed(2)} m²
                                </div>
                              </div>
                            </div>

                            {/* Confidence + Customer Captured Room Images */}
                            {req.photoPreviews && req.photoPreviews.length > 0 && (
                              <div className="mt-4">
                                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-[#555977]">
                                  <span className="inline-flex items-center gap-1">
                                    <Ruler className="h-3.5 w-3.5 text-[#141a4a]" />
                                    Captured Room Photos ({req.photoPreviews.length})
                                  </span>
                                  <span>AI Confidence: {req.confidencePercent}%</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                  {req.photoPreviews.map((p, idx) => (
                                    <button
                                      key={`${req.requestId}_p_${idx}`}
                                      type="button"
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        setZoomedPhoto(p);
                                      }}
                                      className={`group relative overflow-hidden rounded-xl bg-[#faf8f2] text-left ${
                                        isFront && idx === selectedRoomPhotoIdx
                                          ? 'ring-2 ring-[#141a4a]'
                                          : ''
                                      }`}
                                    >
                                      <img
                                        src={p.dataUrl}
                                        alt={p.areaLabel}
                                        className="h-20 w-full object-cover transition group-hover:scale-105"
                                      />
                                      <div className="truncate px-2 py-1 text-[10px] font-semibold text-[#141a4a]">
                                        {p.areaLabel}
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Notes */}
                            {req.notes && (
                              <div className="mt-3 text-xs text-[#555977]">
                                <span className="font-semibold text-[#141a4a]">Customer Note: </span>
                                {req.notes}
                              </div>
                            )}

                            {/* Customer Reply & Payment Progress */}
                            {(req.customerReply || req.customerDecision || req.paymentStatus) && (
                              <div className="mt-3 space-y-1.5 rounded-xl border border-[#e3dfd3] bg-[#faf8f2] p-3 text-xs text-[#141a4a]">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1 font-semibold text-[#3a49c9]">
                                    <MessageSquare className="h-3.5 w-3.5" />
                                    {req.customerDecision === 'accepted'
                                      ? 'Customer Accepted Design & Quote'
                                      : 'Customer Response'}
                                  </span>
                                  {req.paymentReference && (
                                    <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] font-semibold">
                                      Ref: {req.paymentReference}
                                    </span>
                                  )}
                                </div>
                                {req.customerReply && (
                                  <p className="text-xs text-[#141a4a]">{req.customerReply}</p>
                                )}
                                {req.paymentStatus && (
                                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-semibold">
                                    <span>
                                      Payment:{' '}
                                      {req.paymentStatus === 'paid'
                                        ? 'Confirmed Paid'
                                        : req.paymentStatus === 'proof_submitted'
                                          ? 'Customer Marked Payment Sent'
                                          : 'Pending Transfer / Settlement'}
                                    </span>
                                    {req.paymentMethod && (
                                      <span className="text-[#555977]">
                                        ({req.paymentMethod.replace(/_/g, ' ')})
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* AI SPACE STAGING WITH GALLERY ITEMS + NIGERIAN NAIRA QUOTE (FRONT CARD) */}
                            {isFront && (
                              <div
                                className="mt-4 space-y-3 border-t border-[#eeece5] pt-4"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#141a4a] text-[#f7d23a]">
                                      <Wand2 className="h-3.5 w-3.5" />
                                    </div>
                                    <div>
                                      <div className="text-xs font-semibold text-[#141a4a]">
                                        Upload Gallery Items &amp; Generate Customer&apos;s Space
                                      </div>
                                      <div className="text-[10px] text-[#555977]">
                                        Attach available cookware, flasks or items from your Gallery, let AI place them in the Customer&apos;s room, and quote in ₦.
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                {/* Step 1: Choose Customer Room Photo if multiple */}
                                {req.photoPreviews && req.photoPreviews.length > 1 && (
                                  <div>
                                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                      1. Target Customer Space Photo
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {req.photoPreviews.map((p, idx) => (
                                        <button
                                          key={`${req.requestId}_target_${idx}`}
                                          type="button"
                                          onClick={() => setSelectedRoomPhotoIdx(idx)}
                                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                                            idx === selectedRoomPhotoIdx
                                              ? 'bg-[#141a4a] text-[#f7d23a]'
                                              : 'border border-[#dcd8cc] bg-white text-[#141a4a]'
                                          }`}
                                        >
                                          {p.areaLabel}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* Step 2: Upload Materials from Gallery */}
                                <div>
                                  <div className="mb-1.5 flex items-center justify-between">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                      Available Store Items from Gallery ({galleryMaterials.length}/4)
                                    </span>
                                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-[11px] font-semibold text-[#141a4a] shadow-sm ring-1 ring-[#dcd8cc] hover:bg-[#f4f2eb]">
                                      <ImagePlus className="h-3.5 w-3.5 text-[#3a49c9]" />
                                      Upload from Gallery
                                      <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        onChange={handleGalleryFilesChange}
                                        className="hidden"
                                      />
                                    </label>
                                  </div>

                                  {galleryMaterials.length > 0 && (
                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                      {galleryMaterials.map((mat) => (
                                        <div
                                          key={mat.materialId}
                                          className="relative rounded-xl border border-[#dcd8cc] bg-white p-1.5"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => handleRemoveMaterial(mat.materialId)}
                                            aria-label="Remove item"
                                            className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#141a4a]/85 text-white hover:bg-red-600"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                          <img
                                            src={mat.dataUrl}
                                            alt={mat.label}
                                            className="h-16 w-full rounded-lg object-cover"
                                          />
                                          <input
                                            type="text"
                                            maxLength={60}
                                            value={mat.label}
                                            onChange={(e) =>
                                              handleMaterialLabelChange(mat.materialId, e.target.value)
                                            }
                                            placeholder="Item name (e.g. Flask)"
                                            className="mt-1 w-full rounded-md border border-[#e3dfd3] bg-[#faf8f2] px-1.5 py-1 text-[10px] font-semibold text-[#141a4a] outline-none focus:border-[#141a4a]"
                                          />
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                {/* Step 3: AI Room Decoration Style & Options */}
                                <div className="space-y-2.5 rounded-2xl border border-[#e3dfd3] bg-[#faf8f2] p-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                      AI Room Decoration Style
                                    </span>
                                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#141a4a]">
                                      <input
                                        type="checkbox"
                                        checked={beautifyEmptyRoom}
                                        onChange={(e) => {
                                          const checked = e.target.checked;
                                          setBeautifyEmptyRoom(checked);
                                          if (aiPlacements.length > 0) {
                                            void rerenderCompositeLive(
                                              req,
                                              aiPlacements,
                                              aiRoomAtmosphere,
                                              decorationStyle,
                                              checked
                                            );
                                          }
                                        }}
                                        className="h-3.5 w-3.5 accent-[#141a4a]"
                                      />
                                      Beautify empty walls, rug &amp; lighting
                                    </label>
                                  </div>

                                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                                    {DECORATION_STYLE_PRESETS.map((preset) => {
                                      const active = decorationStyle === preset.id;
                                      return (
                                        <button
                                          key={preset.id}
                                          type="button"
                                          onClick={() => {
                                            setDecorationStyle(preset.id);
                                            if (aiPlacements.length > 0) {
                                              void rerenderCompositeLive(
                                                req,
                                                aiPlacements,
                                                aiRoomAtmosphere,
                                                preset.id,
                                                beautifyEmptyRoom
                                              );
                                            }
                                          }}
                                          className={`rounded-xl border px-2.5 py-1.5 text-left transition ${
                                            active
                                              ? 'border-[#141a4a] bg-[#141a4a] text-[#f7d23a]'
                                              : 'border-[#dcd8cc] bg-white text-[#141a4a] hover:border-[#141a4a]/40'
                                          }`}
                                        >
                                          <div className="text-[11px] font-semibold">{preset.label}</div>
                                          <div
                                            className={`truncate text-[9px] ${
                                              active ? 'text-white/80' : 'text-[#555977]'
                                            }`}
                                          >
                                            {preset.hint}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>

                                  <input
                                    type="text"
                                    maxLength={240}
                                    value={aiInstruction}
                                    onChange={(e) => setAiInstruction(e.target.value)}
                                    placeholder="Optional decorator guide (e.g. Center sofa on back wall, table in front, warm light)"
                                    className="w-full rounded-xl border border-[#dcd8cc] bg-white px-3 py-2 text-[11px] text-[#141a4a] outline-none focus:border-[#141a4a]"
                                  />

                                  <button
                                    type="button"
                                    disabled={
                                      isGeneratingPlace ||
                                      galleryMaterials.length === 0 ||
                                      !req.photoPreviews ||
                                      req.photoPreviews.length === 0
                                    }
                                    onClick={() => handleGenerateCustomerPlaceWithItems(req)}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#141a4a] px-4 py-2.5 text-xs font-semibold text-[#f7d23a] shadow-sm transition hover:bg-[#232c75] disabled:cursor-not-allowed disabled:opacity-45"
                                  >
                                    {isGeneratingPlace ? (
                                      <>
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                        AI Decorating Customer&apos;s Room with Your Items…
                                      </>
                                    ) : (
                                      <>
                                        <Sparkles className="h-4 w-4" />
                                        {generatedPreviewUrl
                                          ? 'Regenerate AI Room Decoration'
                                          : 'Decorate Customer Space with AI'}
                                      </>
                                    )}
                                  </button>
                                </div>

                                {/* Generated AI Preview Result + Interactive Decorator Controls */}
                                {generatedPreviewUrl && (
                                  <div className="space-y-2.5 pt-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#141a4a]">
                                      <span className="inline-flex items-center gap-1.5">
                                        <Sparkles className="h-3.5 w-3.5 text-[#eab32e]" />
                                        {showOriginalCompare
                                          ? 'Original Customer Space (Before)'
                                          : 'AI Decorated Customer Space (After)'}
                                      </span>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => setShowOriginalCompare((prev) => !prev)}
                                          className="inline-flex items-center gap-1 rounded-lg border border-[#dcd8cc] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
                                        >
                                          <Eye className="h-3 w-3" />
                                          {showOriginalCompare ? 'Show AI Decorated' : 'Before / After'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setZoomedPhoto({
                                              areaLabel: `${normalizeCustomerName(req.clientName)} · ${
                                                showOriginalCompare
                                                  ? `Original ${req.roomType}`
                                                  : `AI Decorated ${req.roomType}`
                                              }`,
                                              dataUrl:
                                                showOriginalCompare &&
                                                (req.photoPreviews?.[selectedRoomPhotoIdx]?.dataUrl ||
                                                  req.photoPreviews?.[0]?.dataUrl)
                                                  ? req.photoPreviews?.[selectedRoomPhotoIdx]?.dataUrl ||
                                                    req.photoPreviews[0].dataUrl
                                                  : generatedPreviewUrl,
                                            })
                                          }
                                          className="inline-flex items-center gap-1 rounded-lg bg-[#141a4a] px-2.5 py-1 text-[10px] font-semibold text-[#f7d23a] hover:bg-[#232c75]"
                                        >
                                          <Maximize2 className="h-3 w-3" />
                                          Zoom
                                        </button>
                                      </div>
                                    </div>

                                    <div
                                      onClick={(ev) => {
                                        if (
                                          showOriginalCompare ||
                                          aiPlacements.length === 0 ||
                                          selectedPlacementIdx >= aiPlacements.length
                                        ) {
                                          return;
                                        }
                                        const rect = ev.currentTarget.getBoundingClientRect();
                                        if (rect.width <= 0 || rect.height <= 0) return;
                                        const clickX = Math.min(
                                          0.94,
                                          Math.max(0.06, (ev.clientX - rect.left) / rect.width)
                                        );
                                        const clickY = Math.min(
                                          0.96,
                                          Math.max(0.26, (ev.clientY - rect.top) / rect.height)
                                        );
                                        handleUpdatePlacementField(req, selectedPlacementIdx, (cur) => ({
                                          ...cur,
                                          targetX: clickX,
                                          targetY: clickY,
                                        }));
                                      }}
                                      title={
                                        !showOriginalCompare && aiPlacements.length > 0
                                          ? 'Tap anywhere on the photo to place the selected item there'
                                          : undefined
                                      }
                                      className={`relative overflow-hidden rounded-2xl border border-[#dcd8cc] bg-[#faf8f2] ${
                                        !showOriginalCompare && aiPlacements.length > 0
                                          ? 'cursor-crosshair'
                                          : ''
                                      }`}
                                    >
                                      <img
                                        src={
                                          showOriginalCompare
                                            ? req.photoPreviews?.[selectedRoomPhotoIdx]?.dataUrl ||
                                              req.photoPreviews?.[0]?.dataUrl ||
                                              generatedPreviewUrl
                                            : generatedPreviewUrl
                                        }
                                        alt={
                                          showOriginalCompare
                                            ? 'Original customer room'
                                            : 'AI decorated customer room'
                                        }
                                        className="max-h-72 w-full object-contain bg-[#10142c]/5"
                                      />
                                      {!showOriginalCompare && aiPlacements.length > 0 && (
                                        <span className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-[#141a4a]/80 px-2 py-0.5 text-[10px] font-medium text-[#f7d23a] backdrop-blur-sm">
                                          Tap image to reposition selected item
                                        </span>
                                      )}
                                    </div>

                                    {/* Live Item Fine-Tune Bar (instant <25ms re-composite) */}
                                    {!showOriginalCompare && aiPlacements.length > 0 && (
                                      <div className="space-y-2 rounded-xl border border-[#e3dfd3] bg-[#faf8f2] p-2.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                            <SlidersHorizontal className="h-3 w-3 text-[#141a4a]" />
                                            Fine-Tune Fit ({aiPlacements[selectedPlacementIdx]?.itemLabel || 'Item'})
                                          </span>
                                          <div className="flex flex-wrap gap-1">
                                            {aiPlacements.map((pl, idx) => (
                                              <button
                                                key={`${pl.materialIndex}_${idx}`}
                                                type="button"
                                                onClick={() => setSelectedPlacementIdx(idx)}
                                                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                                                  selectedPlacementIdx === idx
                                                    ? 'bg-[#141a4a] text-[#f7d23a]'
                                                    : 'border border-[#dcd8cc] bg-white text-[#141a4a]'
                                                }`}
                                              >
                                                {pl.itemLabel}
                                              </button>
                                            ))}
                                          </div>
                                        </div>

                                        {aiPlacements[selectedPlacementIdx] && (
                                          <div className="grid gap-2 sm:grid-cols-3">
                                            <label className="block text-[10px] font-medium text-[#555977]">
                                              Scale ({Math.round(aiPlacements[selectedPlacementIdx].scaleWidthFraction * 100)}%)
                                              <input
                                                type="range"
                                                min={0.1}
                                                max={0.7}
                                                step={0.02}
                                                value={aiPlacements[selectedPlacementIdx].scaleWidthFraction}
                                                onChange={(e) => {
                                                  const v = Number(e.target.value);
                                                  handleUpdatePlacementField(req, selectedPlacementIdx, (cur) => ({
                                                    ...cur,
                                                    scaleWidthFraction: v,
                                                  }));
                                                }}
                                                className="mt-1 block w-full accent-[#141a4a]"
                                              />
                                            </label>

                                            <label className="block text-[10px] font-medium text-[#555977]">
                                              Wall Perspective Tilt ({Math.round((aiPlacements[selectedPlacementIdx].perspectiveSkewY || 0) * 100)})
                                              <input
                                                type="range"
                                                min={-0.22}
                                                max={0.22}
                                                step={0.02}
                                                value={aiPlacements[selectedPlacementIdx].perspectiveSkewY || 0}
                                                onChange={(e) => {
                                                  const v = Number(e.target.value);
                                                  handleUpdatePlacementField(req, selectedPlacementIdx, (cur) => ({
                                                    ...cur,
                                                    perspectiveSkewY: v,
                                                    perspectiveTaper: v * 0.45,
                                                  }));
                                                }}
                                                className="mt-1 block w-full accent-[#141a4a]"
                                              />
                                            </label>

                                            <div className="flex flex-wrap items-end gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleUpdatePlacementField(req, selectedPlacementIdx, (cur) => ({
                                                    ...cur,
                                                    flipHorizontal: !cur.flipHorizontal,
                                                  }))
                                                }
                                                className="inline-flex items-center gap-1 rounded-lg border border-[#dcd8cc] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
                                              >
                                                <FlipHorizontal2 className="h-3 w-3" />
                                                Flip
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleUpdatePlacementField(req, selectedPlacementIdx, (cur) => ({
                                                    ...cur,
                                                    layerOrder: ((cur.layerOrder ?? 1) + 1) % 5,
                                                  }))
                                                }
                                                className="inline-flex items-center gap-1 rounded-lg border border-[#dcd8cc] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
                                              >
                                                <Layers className="h-3 w-3" />
                                                Layer ({aiPlacements[selectedPlacementIdx].layerOrder ?? 1})
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => handleGenerateCustomerPlaceWithItems(req)}
                                                className="inline-flex items-center gap-1 rounded-lg border border-[#dcd8cc] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
                                              >
                                                <RotateCcw className="h-3 w-3" />
                                                Reset AI
                                              </button>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {(designSummary || fitAnalysis) && (
                                      <div className="space-y-1 rounded-xl border border-[#e3dfd3] bg-white p-2.5 text-[11px] text-[#555977]">
                                        {designSummary && <p className="leading-relaxed">{designSummary}</p>}
                                        {fitAnalysis && (
                                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eeece5] pt-1.5">
                                            <span className="font-medium text-[#141a4a]">
                                              Spatial Fit: {fitAnalysis}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setQuoteNotesInput((prev) =>
                                                  prev.trim() ? prev : `${designSummary || ''} ${fitAnalysis}`.trim()
                                                )
                                              }
                                              className="rounded-md bg-[#f4f2eb] px-2 py-0.5 text-[10px] font-semibold text-[#141a4a] hover:bg-[#eae5d7]"
                                            >
                                              Copy Fit Note to Quote
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* Step 4: Write Price in Nigerian Naira (₦) + Send Quote */}
                                <div className="grid gap-2.5 pt-1 sm:grid-cols-2">
                                  <div>
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                      Price in Nigerian Naira (₦) *
                                    </label>
                                    <div className="flex items-center rounded-xl border border-[#dcd8cc] bg-white px-3 py-2 focus-within:border-[#141a4a]">
                                      <span className="mr-1.5 text-sm font-bold text-[#141a4a]">
                                        ₦
                                      </span>
                                      <input
                                        type="number"
                                        min={0}
                                        step={500}
                                        placeholder="e.g. 285000"
                                        value={priceNgnInput}
                                        onChange={(e) => setPriceNgnInput(e.target.value)}
                                        className="w-full bg-transparent text-xs font-semibold text-[#141a4a] outline-none"
                                      />
                                    </div>
                                    {Number(priceNgnInput) > 0 && (
                                      <div className="mt-1 text-[10px] font-semibold text-[#3a49c9]">
                                        Formatted: {formatNaira(Number(priceNgnInput))}
                                      </div>
                                    )}
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#555977]">
                                      Message / Item Breakdown for Customer
                                    </label>
                                    <input
                                      type="text"
                                      maxLength={500}
                                      placeholder="e.g. Includes 3-piece stainless flask & cookware set"
                                      value={quoteNotesInput}
                                      onChange={(e) => setQuoteNotesInput(e.target.value)}
                                      className="w-full rounded-xl border border-[#dcd8cc] bg-white px-3 py-2 text-xs text-[#141a4a] outline-none focus:border-[#141a4a]"
                                    />
                                  </div>
                                </div>

                                {quoteSavedBanner && (
                                  <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                                    {quoteSavedBanner}
                                  </div>
                                )}

                                <button
                                  type="button"
                                  disabled={isSendingQuote || !priceNgnInput.trim()}
                                  onClick={() => handleSendNairaQuote(req)}
                                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45"
                                >
                                  {isSendingQuote ? (
                                    <>
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                      Sending Design &amp; Quote…
                                    </>
                                  ) : (
                                    <>
                                      <Upload className="h-4 w-4" />
                                      Send Design &amp; ₦ Quote to Customer
                                    </>
                                  )}
                                </button>
                              </div>
                            )}

                            {/* Action Buttons on Front Card */}
                            {isFront && (
                              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#eeece5] pt-4">
                                <div className="flex flex-wrap gap-2">
                                  {req.status === 'new' && (
                                    <button
                                      type="button"
                                      onClick={() => handleStatusChange(req.requestId, 'reviewed')}
                                      className="rounded-xl border border-[#141a4a] px-3 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#f4f2eb]"
                                    >
                                      Mark Reviewed
                                    </button>
                                  )}
                                  {req.status === 'payment_started' && (
                                    <button
                                      type="button"
                                      disabled={orderActionBusyId === req.requestId}
                                      onClick={() => handleBusinessConfirmPayment(req)}
                                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      {orderActionBusyId === req.requestId
                                        ? 'Confirming…'
                                        : 'Confirm Payment Received'}
                                    </button>
                                  )}
                                  {!['quoted', 'accepted', 'payment_started', 'paid'].includes(
                                    req.status
                                  ) && (
                                    <button
                                      type="button"
                                      onClick={() => handleStatusChange(req.requestId, 'quoted')}
                                      className="rounded-xl bg-[#141a4a] px-3.5 py-1.5 text-xs font-semibold text-[#f7d23a] hover:bg-[#232c75]"
                                    >
                                      Mark Quoted
                                    </button>
                                  )}
                                  {req.status !== 'archived' && (
                                    <button
                                      type="button"
                                      onClick={() => handleStatusChange(req.requestId, 'archived')}
                                      className="inline-flex items-center gap-1 rounded-xl border border-[#dcd8cc] px-3 py-1.5 text-xs font-medium text-[#555977] hover:text-[#141a4a]"
                                    >
                                      <Archive className="h-3.5 w-3.5" /> Archive
                                    </button>
                                  )}
                                </div>

                                {filteredRequests.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleCycleCard(1)}
                                    className="inline-flex items-center gap-1 rounded-xl bg-[#f4f2eb] px-3.5 py-1.5 text-xs font-semibold text-[#141a4a] hover:bg-[#eae6d9]"
                                  >
                                    Next Card <ChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>

                  {/* Quick Jump Deck Strip */}
                  {filteredRequests.length > 1 && (
                    <div className="mx-auto flex max-w-2xl flex-wrap justify-center gap-2 pt-2">
                      {filteredRequests.map((req, idx) => (
                        <button
                          key={req.requestId}
                          type="button"
                          onClick={() => setStackIndex(idx)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                            idx === safeStackIndex
                              ? 'border-[#141a4a] bg-[#141a4a] text-[#f7d23a]'
                              : 'border-[#dcd8cc] bg-white text-[#141a4a] hover:border-[#141a4a]/50'
                          }`}
                        >
                          {req.status === 'new' && (
                            <span className="h-2 w-2 rounded-full bg-emerald-400" />
                          )}
                          <span>{normalizeCustomerName(req.clientName)}</span>
                          <span className="opacity-70">· {req.roomType}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Photo Lightbox inside Business Portal */}
      {zoomedPhoto && (
        <div
          className="fixed inset-0 z-[170] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setZoomedPhoto(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-3xl bg-white p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={zoomedPhoto.dataUrl}
              alt={zoomedPhoto.areaLabel}
              className="max-h-[78vh] w-auto rounded-2xl object-contain"
            />
            <div className="mt-2 flex items-center justify-between px-2 text-xs font-semibold text-[#141a4a]">
              <span>{zoomedPhoto.areaLabel}</span>
              <button
                type="button"
                onClick={() => setZoomedPhoto(null)}
                className="rounded-lg bg-[#141a4a] px-3 py-1 text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

const PreferenceToggleRow: React.FC<{
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}> = ({ label, description, checked, disabled, onToggle }) => (
  <div className="flex items-start justify-between gap-3 py-1">
    <div className="min-w-0">
      <div className="text-xs font-semibold text-[#141a4a]">{label}</div>
      <div className="text-[11px] leading-snug text-[#555977]">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#141a4a] disabled:opacity-60 ${
        checked ? 'bg-[#141a4a]' : 'bg-[#d5d0c3]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
          checked ? 'translate-x-4.5 bg-[#f7d23a]' : 'translate-x-1 bg-white'
        }`}
      />
    </button>
  </div>
);

const GoogleMark: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
    />
  </svg>
);
