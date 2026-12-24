# VIMS Events — Mobile App (`apps/mobile`)

React Native (Expo + TypeScript) mobile frontend for VIMS Events, styled with the light sky-blue card aesthetic and connected to the same `apps/api` backend.

## Quick Start (Preview on Phone via Expo Go)

```bash
cd apps/mobile
npm install
npx expo start --tunnel
```

1. Install **Expo Go** from Google Play Store / Apple App Store.
2. Scan the QR code shown in your terminal.
3. Open the **Settings** tab in the app and set your **Backend Server URL** (e.g. your Cloudflare Tunnel `https://.../api/v1` or `https://se.vimsenterprise.com/api/v1`).

## Screens Included
- **Home:** Greeting header, Live Event card, Profile Status card, primary `Scan Event QR / Visiting Card` CTA, `Who do you want to connect?`, Today's Event Summary.
- **Scan:** Camera / Gallery Visiting Card scan (`POST /api/v1/ocr/scan-card` RapidOCR + AI fallback) → Auto-filled form + Profile Completeness % → `Who do you want to connect?` with default-checked `Connect to all [Category]` + Top Rated search.
- **Network:** Event-isolated community feed with search, category filter, `⭐ Top Rated` badges, and Connect requests.
- **Settings:** Digital Visiting Card preview, Backend Server URL switcher, Sign Out.
