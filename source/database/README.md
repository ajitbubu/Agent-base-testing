# Database schema

The executable PostgreSQL schema is managed by Prisma in `apps/api/prisma`.
Run `npm run db:migrate` from the `source` directory to apply committed migrations.
Do not edit the database manually or use `prisma db push` for shared environments.
