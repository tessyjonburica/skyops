import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { ENV, type Env } from './config/env.js';
import { Activity } from './http/activity.js';
import { createOpenApiDocument } from './openapi.js';

type IoOptions = Parameters<IoAdapter['createIOServer']>[1];

/** Socket.IO (the ops centre's live feed) with the same CORS origins as HTTP. */
class CorsIoAdapter extends IoAdapter {
  constructor(
    app: NestExpressApplication,
    private readonly origins: string[],
  ) {
    super(app);
  }

  override createIOServer(
    port: number,
    options?: IoOptions,
  ): ReturnType<IoAdapter['createIOServer']> {
    return super.createIOServer(port, {
      ...options,
      cors: { origin: this.origins, credentials: true },
    } as IoOptions);
  }
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Render sits behind one proxy: rate limits should see the caller's address, not the proxy's.
  app.set('trust proxy', 1);
  const env = app.get<Env>(ENV);

  app.use(app.get(Activity).middleware);

  app.enableCors({
    origin: env.WEB_ORIGIN.split(','),
    credentials: true,
    // Browsers ask permission before every signed-in request; let them remember the answer
    // (Chrome's limit is two hours) instead of paying a second round trip each time.
    maxAge: 7200,
  });
  app.useWebSocketAdapter(new CorsIoAdapter(app, env.WEB_ORIGIN.split(',')));
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
  app.enableShutdownHooks();

  SwaggerModule.setup('docs', app, () => createOpenApiDocument(app));

  await app.listen(env.PORT);
}

await bootstrap();
