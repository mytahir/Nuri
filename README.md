# noor-smart

noor-smart is a kitchenware and living storefront paired with tools for planning home and commercial spaces. The app combines an immersive product showcase with a smart room-scanning experience: customers can capture a room, review AI-assisted spatial estimates, save scans, and—with explicit consent—send a request to a registered business. Business accounts can manage their store profile and respond to customer requests with product previews, a visualized design, and a quote.

> **Brand name:** Use **noor-smart** in customer-facing documentation and communication. The GitHub repository is currently named `Nuri`.

## What the app includes

- **Kitchen and living storefront:** A responsive, image-led landing page with kitchen and furniture showcases, product navigation, and search.
- **Smart room scanning:** Guided, multi-angle room photo capture with lighting and sharpness feedback, optional reference-dimension calibration, and AI-assisted room and feature analysis.
- **Scan results and saved scans:** Review estimated room dimensions, detected features, openings, obstructions, confidence, and a floor-plan style report. Signed-in customers can save, revisit, and delete their scans.
- **Business portal:** Google-authenticated client and business accounts, business profiles, a registered-business directory, and customer request management.
- **Consent-based requests and visualization:** Customers explicitly consent before sharing scan photos or measurements. Businesses can prepare a visual placement of gallery items in a customer room and send a quote.
- **Installable web app:** The app registers a service worker and includes a prompt for installing it as a Progressive Web App (PWA) where supported.

## Technology

- React 19 and TypeScript
- Vite 8, Tailwind CSS 4, and Motion
- Express server for the app and server-side AI endpoints
- Firebase Authentication and Cloud Firestore
- Google Gemini via `@google/genai` for room analysis and spatial product visualization
- `vite-plugin-pwa` for PWA support

## Requirements

- Node.js with support for the project’s TypeScript tooling, or Bun
- A Google Gemini API key for AI analysis and visualization
- The Firebase project configured in `firebase-applet-config.json` for authentication and Firestore features

## Getting started

1. Clone the repository and install dependencies:

   ```bash
   npm install
   ```

   The repository also includes a Bun lockfile, so you can use `bun install` instead.

2. Configure the environment. Copy `.env.example` to `.env` and set `GEMINI_API_KEY` to a valid Gemini API key. `APP_URL` is included in the example for hosted environments that need the app URL. Do not commit real secrets.

   Without a valid Gemini key, the storefront can still start, but the AI analysis and visualization endpoints return a service-unavailable response.

3. Start the development server:

   ```bash
   npm run dev
   ```

   This starts the Express server with Vite development middleware at `http://localhost:3000` by default. Set `PORT` in the environment to use a different port.

## Build and run

```bash
npm run build
npm start
```

The build command creates the Vite production assets in `dist`. In production, the Express server serves those assets and falls back to the app entry point for client-side navigation. The `start` script runs `server.ts` directly; use a Node.js version/runtime that supports this setup, or run the server with a TypeScript runner such as `tsx` if your deployment runtime requires it.

Other available scripts:

- `npm run preview` — preview the Vite build.
- `npm run lint` — run TypeScript type checking (`tsc --noEmit`).
- `npm run clean` — remove the build output and generated `server.js`.

## Configuration and integrations

### Gemini AI

The Express server reads `GEMINI_API_KEY` from the environment. Keep this secret on the server; do not expose it in browser code. The key is used by these endpoints:

- `GET /api/health` — returns server health and whether a Gemini key is configured.
- `POST /api/scans/analyze` — analyzes up to 10 captured room images and optional calibration/depth-capability information.
- `POST /api/business/visualize-place` — proposes placements for up to four gallery items in a customer room photo.

AI estimates from ordinary photos are approximate, not a substitute for verified measurements. The app’s analysis prompt notes that monocular browser photos alone cannot guarantee exact physical dimensions; users should calibrate or verify measurements before ordering or installation.

### Firebase

Firebase settings are loaded by the client from `firebase-applet-config.json`. Configure Google sign-in and authorize the development and production hostnames in Firebase Authentication. Firestore collections used by the app include user profiles, business profiles, store requests, scans and scan photos, and quotation requests. Review and deploy `firestore.rules` to the intended Firebase project before making the app available. See [the security specification](security_spec.md) for the access model.

## Privacy and security

- Scan records and photos are associated with the signed-in customer and protected by Firestore security rules.
- A customer must explicitly consent before scan photos or measurements are shared in a business or quotation request.
- Business request access is restricted to the requesting customer and receiving business; business owners can update quote-related fields under the rules.
- Keep Gemini credentials server-side, review Firebase configuration and authorized domains before deployment, and avoid using real customer data in development.

These controls depend on deploying the intended Firestore rules to the Firebase project. Review the rules and test them in the Firebase Emulator Suite before production use.

## Project map

```text
.
├── server.ts                     # Express server, health check, and Gemini API endpoints
├── index.html                    # Storefront shell, page content, and styles
├── src/
│   ├── App.tsx                   # React entry component
│   ├── components/               # Camera, scan, account, business, and PWA UI
│   ├── services/                 # Firebase, depth/vision, and visualization services
│   ├── hooks/                    # Shared React hooks
│   ├── types/                    # TypeScript data models
│   └── constants/                # Shared application constants
├── firebase-applet-config.json   # Firebase client configuration
├── firestore.rules               # Firestore authorization and validation rules
├── firestore.rules.test.ts       # Firestore access test matrix
└── security_spec.md              # Security/access specification
```

## Troubleshooting

- **AI features report that they are not configured:** Set a valid `GEMINI_API_KEY` in the server environment and restart the server.
- **Google sign-in rejects the site:** Add the current hostname to Firebase Authentication’s authorized domains.
- **Firestore requests fail:** Check the Firebase configuration, network access, signed-in account, and deployed Firestore rules.
- **Room estimates look uncertain:** Improve lighting and capture sharp images from multiple angles; provide a known reference measurement and verify important dimensions manually.

## License

No license is specified in this repository. Contact the repository owner before redistributing or reusing the code.
