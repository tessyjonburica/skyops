import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { ENV, type Env } from './config/env.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const env = app.get<Env>(ENV);

  app.enableCors({ origin: env.WEB_ORIGIN.split(','), credentials: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
  app.enableShutdownHooks();

  const openApi = new DocumentBuilder()
    .setTitle('SkyOps API')
    .setDescription(
      'Mini airline platform: reservations, crew legality, operations control, disruption recovery.',
    )
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, openApi),
  );

  await app.listen(env.PORT);
}

await bootstrap();
