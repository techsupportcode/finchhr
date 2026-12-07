# FinchHR console

HR web console for Finchglow Holdings. Next.js 16 (App Router), Tailwind v4, TanStack Query, Supabase.

```bash
npm install
npm run dev      # http://localhost:3000
npx tsc --noEmit && npx eslint src && npx next build   # must pass before committing
```

`.env` holds the public Supabase URL and publishable key. Every rule is enforced in Postgres (RLS and RPCs in `supabase/migrations`); the console only hides what the database would refuse anyway.

Deploy on Vercel with root directory `apps/admin` (planned: hr.finchglowholdings.com).
