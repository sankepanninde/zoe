import 'dotenv/config';
import { execSync } from 'node:child_process';
import { afterAll, beforeAll, beforeEach } from 'vitest';

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) {
  throw new Error('DATABASE_URL_TEST no está definido en backend/.env');
}

const dbName = new URL(testUrl).pathname.replace(/^\//, '');
if (!/test/i.test(dbName)) {
  throw new Error(
    `Abortado por seguridad: DATABASE_URL_TEST apunta a "${dbName}" y no contiene "test".`
  );
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testUrl;

beforeAll(() => {
  execSync('npx prisma db push --skip-generate', {
    stdio: 'inherit',
    timeout: 50000,
  });
});

beforeEach(async () => {
  const { prisma } = await import('../src/lib/prisma.js');
  await prisma.notification.deleteMany();
  await prisma.calendarToken.deleteMany();
  await prisma.positionRequirement.deleteMany();
  await prisma.availabilityBlock.deleteMany();
  await prisma.availabilityService.deleteMany();
  await prisma.availability.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.userMinistry.deleteMany();
  await prisma.ministry.deleteMany();
  await prisma.service.deleteMany();
  await prisma.serviceType.deleteMany();
  await prisma.user.deleteMany();
  await prisma.church.deleteMany();
});

afterAll(async () => {
  const { prisma } = await import('../src/lib/prisma.js');
  await prisma.$disconnect();
});