import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { ENV, type Env } from './config/env.js';
import { createOpenApiDocument } from './openapi.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Render sits behind one proxy: rate limits should see the caller's address, not the proxy's.
  app.set('trust proxy', 1);
  const env = app.get<Env>(ENV);

  app.enableCors({ origin: env.WEB_ORIGIN.split(','), credentials: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
  app.enableShutdownHooks();

  SwaggerModule.setup('docs', app, () => createOpenApiDocument(app));

  await app.listen(env.PORT);
}

await bootstrap();
