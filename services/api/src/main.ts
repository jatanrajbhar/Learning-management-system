import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp, configureWebSockets } from './bootstrap.js';
import { loadEnv } from './config/env.js';
import { StorageService } from './storage/storage.service.js';

async function bootstrap() {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    // Keeps the exact request bytes for webhook signature checks (req.rawBody).
    rawBody: true,
  });
  configureApp(app, env);
  await configureWebSockets(app, env);
  // Locally (and in end-to-end runs) create the private bucket if it is missing. In production the
  // bucket is provisioned with the storage service, and this account may not create buckets.
  if (env.NODE_ENV !== 'production') await app.get(StorageService).ensureBucket();
  await app.listen(env.API_PORT);
  Logger.log(`API listening on ${env.API_PUBLIC_URL} (${env.NODE_ENV})`, 'Bootstrap');
}

void bootstrap();
