import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { TrimPipe } from './common/pipes/trim.pipe';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';
import { DatabaseExceptionFilter } from './common/filters/database-exception.filter';
import { TimingInterceptor } from './common/interceptors/timing.interceptor';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // public/client.html -> http://localhost:3000/client.html (той самий origin,
  // що й REST/SSE/Socket.IO). Статика віддається до гардів Nest.
  app.useStaticAssets(join(__dirname, '..', 'public'));

  // REST і SSE для сторінки, відкритої з іншого origin (напр. Live Server)
  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? 'http://localhost:5500')
      .split(',')
      .map((origin) => origin.trim()),
  });

  // Розбирає заголовок Cookie у req.cookies (потрібно для refresh token)
  app.use(cookieParser());

  app.useGlobalPipes(
    new TrimPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(
    new DatabaseExceptionFilter(),
    new GlobalExceptionFilter(),
  );
  app.useGlobalInterceptors(new TimingInterceptor());

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
