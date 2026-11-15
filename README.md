# Nuri

Nuri is an AI-powered customer-to-business buying platform designed to help shoppers discover the best products, compare offers, and connect with the right businesses faster and with more confidence. The platform acts as an intelligent intermediary between customers and merchants, using artificial intelligence to understand intent, evaluate options, and match people with the most relevant businesses and products.

Nuri is built for modern commerce where decisions are not just about price—they are also about fit, value, quality, and business suitability. By combining product discovery, customer context, and intelligent matching, Nuri helps customers make smarter buying decisions while helping businesses reach the right audience with better conversion opportunities.

> **Brand name:** Use **Nuri** in customer-facing documentation and communication. The GitHub repository is currently named `Nuri`.

## Why Nuri

- **AI-powered buying intelligence:** Understands customer preferences, budget, intent, and context to recommend the most suitable options.
- **Best-buy matching:** Evaluates products, pricing, and business fit to surface the strongest purchase decisions.
- **Business-to-customer connection:** Helps businesses discover and serve the right customers based on real demand and needs.
- **Smart commerce experience:** Supports product discovery, quote requests, room-aware recommendations, and purchase decision support in one streamlined journey.

## What the app includes

- **Smart storefront for home and kitchen products:** A polished, responsive shopping experience focused on home essentials, kitchenware, and lifestyle goods.
- **AI-assisted product and business matching:** Recommends relevant businesses and products based on customer needs, intent, and shopping context.
- **Best-buy recommendation logic:** Helps customers compare options and identify stronger value without relying only on price alone.
- **Customer and business accounts:** Secure user flows for shoppers and merchants with profile management and business discovery.
- **Room-aware product placement and planning:** Customers can capture room images, analyze their spaces, and receive AI-informed product fit suggestions.
- **Quotation and request workflows:** Customers can request business responses for products or placements with consent-based sharing of photos and measurements.
- **Installable web app experience:** Functions as a PWA for a more app-like experience on supported devices.

## Technology

- React 19 and TypeScript
- Vite 8, Tailwind CSS 4, and Motion
- Express server for the app and AI-powered endpoints
- Firebase Authentication and Cloud Firestore
- Google Gemini via `@google/genai` for analysis and recommendation features
- `vite-plugin-pwa` for PWA support

## Requirements

- Node.js with support for the project’s TypeScript tooling, or Bun
- A Google Gemini API key for AI analysis and matching features
- A Firebase project configured in `firebase-applet-config.json` for authentication and Firestore features

## Getting started

1. Clone the repository and install dependencies:

   ```bash
   npm install
   ```

   The repository also includes a Bun lockfile, so you can use `bun install` instead.

2. Configure the environment. Copy `.env.example` to `.env` and set `GEMINI_API_KEY` to a valid Gemini API key. `APP_URL` is included in the example for hosted environments that need the app URL.

   Without a valid Gemini key, the storefront can still start, but the AI analysis and matching endpoints return a service-unavailable response.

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

The build command creates the Vite production assets in `dist`. In production, the Express server serves those assets and falls back to the app entry point for client-side navigation. The `start` script runs the Express app in production mode.

Other available scripts:

- `npm run preview` — preview the Vite build.
- `npm run lint` — run TypeScript type checking (`tsc --noEmit`).
- `npm run clean` — remove the build output and generated `server.js`.

## Configuration and integrations

### Gemini AI

The Express server reads `GEMINI_API_KEY` from the environment. Keep this secret on the server; do not expose it in browser code. The key is used by these endpoints:

- `GET /api/health` — returns server health and whether a Gemini key is configured.
- `POST /api/scans/analyze` — analyzes room images and context to support product and layout recommendations.
- `POST /api/business/visualize-place` — proposes placements for products in a customer room photo.

AI estimates from ordinary photos are approximate, not a substitute for verified measurements. The app’s analysis prompt notes that monocular browser photos alone cannot guarantee exact physical dimensions.

### Firebase

Firebase settings are loaded by the client from `firebase-applet-config.json`. Configure Google sign-in and authorize the development and production hostnames in Firebase Authentication. Firestore rules govern access to customer data, business requests, and stored scan data.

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
├── security_spec.md              # Security/access specification
```

## Troubleshooting

- **AI features report that they are not configured:** Set a valid `GEMINI_API_KEY` in the server environment and restart the server.
- **Google sign-in rejects the site:** Add the current hostname to Firebase Authentication’s authorized domains.
- **Firestore requests fail:** Check the Firebase configuration, network access, signed-in account, and deployed Firestore rules.
- **Room estimates look uncertain:** Improve lighting and capture sharp images from multiple angles; provide a known reference measurement and verify important dimensions manually.

## License

No license is specified in this repository. Contact the repository owner before redistributing or reusing the code.
