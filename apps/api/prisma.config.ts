// Prisma CLI config (Prisma 7). The CLI does not load .env by itself, hence dotenv.
// Migrations use the DIRECT Neon connection; the running app uses the pooled one (see PrismaService).
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env['DIRECT_URL'] ?? process.env['DATABASE_URL'] ?? '',
  },
});
