# InvSync Deployment Guide (Vercel + Neon)

## 1. Neon PostgreSQL Setup
- **Runtime (`DATABASE_URL`):** Use the Neon **pooled** (`-pooler`) connection string.
- **Migrations & Worker (`DIRECT_DATABASE_URL`):** Use the Neon **direct** (non-pooler) connection string.
- Run migrations before first deploy:
  ```bash
  npm run db:migrate
  ```

## 2. Vercel Environment Variables
Set in Vercel Project Settings:
- `DATABASE_URL` (Neon pooled)
- `DIRECT_DATABASE_URL` (Neon direct)
- `APP_URL` (your Vercel deployment URL)
- `WORKER_SECRET` (32+ char random hex)
- `ADMIN_TOKEN` (32+ char random hex)

## 3. Worker & Retention Triggers
- **Vercel Hobby Cron (`vercel.json`):** Daily trigger at `00:00 UTC` on `/api/internal/worker/drain`.
- **GitHub Actions (`.github/workflows/worker-drain.yml`):** Every 15 minutes (requires `APP_URL` repo variable and `WORKER_SECRET` repo secret).
- **Retention Purge (`/api/internal/purge`):** Deletes `lab_attempts` > 7d, `succeeded` jobs > 24h, and `relayed` outbox events > 7d.
