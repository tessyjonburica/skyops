// Writes the OpenAPI document to a file without starting the server or touching a database.
// Usage: pnpm --filter api openapi:export  (then pnpm --filter web api:types)
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env['JOBS'] = 'off';
process.env['DATABASE_URL'] ??=
  'postgresql://openapi:openapi@localhost:5432/openapi';

const { NestFactory } = await import('@nestjs/core');
const { AppModule } = await import('./app.module.js');
const { createOpenApiDocument } = await import('./openapi.js');

const app = await NestFactory.create(AppModule, { logger: false });
app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
await app.init();
const out = resolve(process.argv[2] ?? '../web/src/lib/api/openapi.json');
writeFileSync(out, `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`);
await app.close();
console.log(`OpenAPI written to ${out}`);
