# Raaga PWA — Production Deployment Guide

## Production Architecture

```
Browser / Installed PWA
        |
        v
React + Vite static frontend (HTTPS, SPA fallback)
        |
        v
Same-origin /api reverse proxy
        |
        v
JioSaavn Hono + Bun backend (jiosaavn-api-test)
        |
        v
JioSaavn upstream
```

> **Note:** The `jiosaavn-api-test` backend runs on **Bun + Hono**. Standard serverless platforms like Vercel cannot run the Bun server directly without adapting it; deploy the backend as a long-running Bun/Docker service behind a reverse proxy (Nginx, Caddy, Cloudflare, or a PaaS like Railway/Fly.io/Render).

---

## 1. Backend (`jiosaavn-api-test`)

### Environment Variables
- `NODE_ENV=production` — Hides internal `5xx` error details from API responses.
- `CORS_ORIGINS=https://your-domain.com` — Comma-separated allowlist of permitted frontend origins (defaults to `http://localhost:5173,http://127.0.0.1:5173`).
- `RATE_LIMIT_MAX=120` — Max requests per IP per minute on `/api/*` (defaults to `120`).

### Health Check
- `GET /api/health` returns `200 OK` with `{ "success": true, "status": "ok", "timestamp": "..." }`.

---

## 2. Frontend (`music-pwa`)

### Build
```bash
npm ci
npm test
npm run build
```
This outputs the static PWA bundle and service worker (`dist/sw.js`) into `dist/`.

### Environment Variables
- `VITE_JIOSAAVN_API_BASE_URL=/api` (default; uses same-origin `/api` reverse proxy).

### Reverse Proxy & SPA Fallback (Example: Nginx)
- Serve `dist/` over **HTTPS** (required for Service Worker registration and PWA installation).
- Route `/api/` to the Bun backend (`http://127.0.0.1:3000`).
- Configure SPA fallback to `/index.html` for all non-API routes (`try_files $uri $uri/ /index.html;`).
