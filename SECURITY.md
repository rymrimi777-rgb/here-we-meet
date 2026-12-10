# Security configuration

- `SESSION_SECRET` is required in production and is used to hash session cookies.
- `ALLOWED_ORIGINS` is an optional comma-separated list of additional allowed WebSocket origins.
- `NODE_ENV=production` enables secure cookies and HSTS.
- `DATABASE_PATH` and `UPLOADS_DIR` control persistent storage paths.

Deploy behind HTTPS and an HTTPS-terminating reverse proxy. Configure `trust proxy` safely for the proxy network, forward `Host`/`X-Forwarded-Host`, and never expose the Node listener publicly. Keep WebSocket upgrades on the same origin and restrict proxy timeouts only as needed for normal gameplay.
