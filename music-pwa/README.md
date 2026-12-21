# Raaga — JioSaavn music PWA

A React + TypeScript + Vite + Tailwind CSS progressive web app. JioSaavn is the only catalog and playback provider. The UI searches songs, albums, artists, and playlists; streams available tracks through the browser HTML5 Audio element; and keeps a local library in IndexedDB.

This client targets the separately hosted API checkout at D:\pwaMusicApp\jiosaavn-api-test. The API project is not included in this directory and is not modified by the client.

## Run locally on Windows

Use separate terminals.

1. Start the existing self-hosted JioSaavn API (the repository requires Bun):

    cd D:\pwaMusicApp\jiosaavn-api-test
    bun install
    bun run dev

   The API's Bun development server listens on http://127.0.0.1:3000 by default.

2. Start this PWA:

    cd D:\pwaMusicApp\music-pwa
    npm install
    $env:JIOSAAVN_API_TARGET = "http://127.0.0.1:3000"
    npm run dev

   Vite serves http://127.0.0.1:5173 and proxies /api/* to the local API. This client does not configure an API key or secret.

## API configuration

- Development: JIOSAAVN_API_TARGET selects the server Vite proxies /api to. It defaults to http://127.0.0.1:3000.
- Deployment: set VITE_JIOSAAVN_API_BASE_URL to a reachable API base path, or configure the frontend host to reverse proxy same-origin /api requests to the self-hosted API. The browser must reach the API; a cross-origin API must allow the frontend origin through CORS.
- The API wrapper is unofficial and upstream availability can change. A search result does not guarantee a playable stream. The client reports API errors, missing stream links, expired URLs, and network failures.

## Stored data and offline behavior

IndexedDB contains only song metadata for favorites, recently played items, local playlists, and app preferences. Direct stream URLs stay in application memory and are resolved from JioSaavn again when playback is requested. The PWA has no audio uploads, local folders, or download flow, and it does not cache audio or API responses. Playback requires a network connection; offline mode only provides the static app shell.

The queue, current stream URL, player position, and playback state are session memory. The player supports play/pause, seek, volume, quality selection, queue navigation, shuffle, repeat, and browser Media Session actions where supported.



## Third-party API Acknowledgement

Raaga uses an open-source JioSaavn API implementation.

The API implementation is licensed under the MIT License.

Original copyright: Copyright (c) 2024 Sumit Kolhe.

This project is an independent personal project and is not officially affiliated with or endorsed by JioSaavn.
