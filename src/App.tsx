/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { SmartCameraModal } from './components/SmartCameraModal';
import { AccountAndBusinessModal } from './components/AccountAndBusinessModal';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import { FirstVisitTutorial } from './components/FirstVisitTutorial';

export default function App() {
  return (
    <>
      <SmartCameraModal />
      <AccountAndBusinessModal />
      <PWAInstallPrompt />
      <FirstVisitTutorial />
    </>
  );
}
