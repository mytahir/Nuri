import React, { useEffect, useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const DISMISS_KEY = 'noor_pwa_banner_dismissed';

export const PWAInstallPrompt: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [pageReady, setPageReady] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(false);
  const [showManualGuide, setShowManualGuide] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Track online/offline status
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Show install card shortly after initial page load completes (waiting for first-visit tutorial if active)
  useEffect(() => {
    let timer: number | undefined;
    let tutorialDone = false;
    try {
      tutorialDone = localStorage.getItem('noor_smart_tutorial_done') === '1';
    } catch {
      tutorialDone = true;
    }

    const showCard = () => {
      setPageReady(true);
      try {
        if (sessionStorage.getItem(DISMISS_KEY) !== '1') {
          setBannerVisible(true);
        }
      } catch {
        setBannerVisible(true);
      }
    };

    const scheduleShow = () => {
      if (!tutorialDone) return;
      timer = window.setTimeout(showCard, 1250);
    };

    const onTutorialClosed = () => {
      tutorialDone = true;
      timer = window.setTimeout(showCard, 500);
    };

    window.addEventListener('noor:tutorial-closed', onTutorialClosed);

    if (document.readyState === 'complete') {
      scheduleShow();
    } else {
      window.addEventListener('load', scheduleShow, { once: true });
    }

    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('load', scheduleShow);
      window.removeEventListener('noor:tutorial-closed', onTutorialClosed);
    };
  }, []);

  // Sync top navbar Install button (#pwa-nav-install-btn) visibility & click action
  useEffect(() => {
    const navBtn = document.getElementById('pwa-nav-install-btn');
    if (!navBtn) return;

    if (isInstalled) {
      navBtn.style.display = 'none';
      return;
    }

    navBtn.style.display = 'inline-flex';
    const onClick = async () => {
      const result = await install();
      if (result === 'unavailable') {
        setShowManualGuide(true);
      } else if (result === 'accepted') {
        setBannerVisible(false);
      }
    };

    navBtn.addEventListener('click', onClick);
    return () => {
      navBtn.removeEventListener('click', onClick);
    };
  }, [isInstalled, install]);

  const handleInstallClick = async () => {
    const result = await install();
    if (result === 'accepted') {
      setBannerVisible(false);
    } else if (result === 'unavailable') {
      setShowManualGuide(true);
    }
  };

  const handleDismiss = () => {
    setBannerVisible(false);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore storage failure
    }
  };

  return (
    <>
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-[85] flex items-center gap-2 rounded-full bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-black shadow-lg">
          <span className="h-2 w-2 animate-pulse rounded-full bg-black" />
          Offline Mode
        </div>
      )}

      {!isInstalled && pageReady && bannerVisible && (
        <div
          role="region"
          aria-label="Install noor-smart web app"
          className="fixed bottom-4 left-4 z-[75] flex max-w-[calc(100vw-7.5rem)] items-center gap-3 rounded-2xl border border-white/15 bg-[#141a4a]/95 px-3.5 py-2.5 text-white shadow-2xl backdrop-blur-md sm:max-w-xs"
        >
          <img
            src="/pwa-192x192.png"
            alt="noor-smart app icon"
            className="h-10 w-10 shrink-0 rounded-xl border border-white/15 object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-white">Install noor-smart App</div>
            <div className="truncate text-[11px] text-white/75">
              {isInstallable
                ? 'One-tap access from home screen'
                : isIOS
                  ? 'Add to iPhone / iPad Home Screen'
                  : 'Install as a standalone app'}
            </div>
          </div>

          <button
            type="button"
            onClick={handleInstallClick}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#f7d23a] px-3 py-1.5 text-[11px] font-semibold text-[#141a4a] shadow-sm transition hover:bg-[#eab32e]"
          >
            <Download className="h-3.5 w-3.5" />
            Install
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install prompt"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showManualGuide && !isInstalled && (
        <div
          onClick={() => setShowManualGuide(false)}
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[#dcd8cc] bg-white p-6 text-[#141a4a] shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#141a4a] text-[#f7d23a]">
                  {isIOS ? <Share className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
                </div>
                <h3 className="text-base font-semibold">Install noor-smart Web App</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowManualGuide(false)}
                aria-label="Close install instructions"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f4f2eb] text-[#141a4a]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2 text-xs leading-relaxed text-[#555977]">
                <li>
                  1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  2. Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  3. Tap <strong>Add</strong> to launch <strong>noor-smart</strong> anytime.
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2 text-xs leading-relaxed text-[#555977]">
                <li>
                  1. Open your browser menu (<strong>⋮</strong>) or click the{' '}
                  <strong>Install</strong> icon in the address bar.
                </li>
                <li>
                  2. Choose <strong>Install app</strong> / <strong>Add to Home screen</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowManualGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#141a4a] py-2.5 text-xs font-semibold text-[#f7d23a]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
