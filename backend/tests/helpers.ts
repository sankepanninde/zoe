import crypto from 'node:crypto';
import { prisma } from '../src/lib/prisma.js';
import { hashPassword } from '../src/lib/password.js';
import { signAccessToken } from '../src/lib/jwt.js';

export async function crearUsuarioDeTest(opts?: {
  email?: string;
  role?: 'SIERVO' | 'LEADER' | 'ADMIN' | 'DEV';
  churchId?: string;
  name?: string;
}) {
  const email = opts?.email ?? `user-${crypto.randomUUID()}@test.com`;
  const role = opts?.role ?? 'SIERVO';

  const church = opts?.churchId
    ? await prisma.church.findUniqueOrThrow({ where: { id: opts.churchId } })
    : await prisma.church.create({
        data: {
          name: `Iglesia Test ${crypto.randomUUID().slice(0, 8)}`,
          slug: `iglesia-${crypto.randomUUID().slice(0, 8)}`,
        },
      });

  const user = await prisma.user.create({
    data: {
      churchId: church.id,
      email,
      passwordHash: await hashPassword('Password123!'),
      name: opts?.name ?? 'Usuario Test',
      role,
    },
  });

  const accessToken = signAccessToken({ sub: user.id, role });
  return { user, church, accessToken };
}

export async function crearEscenarioCronograma() {
  const adminSetup = await crearUsuarioDeTest({ role: 'ADMIN', name: 'Pastor Admin' });
  const churchId = adminSetup.church.id;

  const leader = await crearUsuarioDeTest({
    churchId,
    role: 'LEADER',
    name: 'Líder Sonido',
  });
  const siervo = await crearUsuarioDeTest({
    churchId,
    role: 'SIERVO',
    name: 'Siervo FOH',
  });

  const minSonido = await prisma.ministry.create({
    data: { churchId, name: 'Sonido', color: '#2563EB', active: true },
  });
  const minAlabanza = await prisma.ministry.create({
    data: { churchId, name: 'Alabanza', color: '#7C3AED', active: true },
  });

  await prisma.userMinistry.createMany({
    data: [
      { userId: leader.user.id, ministryId: minSonido.id, isLeader: true, position: 'FOH' },
      { userId: siervo.user.id, ministryId: minSonido.id, isLeader: false, position: 'FOH' },
    ],
  });

  const serviceType = await prisma.serviceType.create({
    data: { churchId, name: 'Culto Dominical', color: '#3B82F6', active: true },
  });

  const todayKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const service = await prisma.service.create({
    data: {
      churchId,
      serviceTypeId: serviceType.id,
      title: 'Culto de Prueba',
      date: new Date(`${todayKey}T12:00:00.000Z`),
      startTime: '10:00',
      endTime: '12:00',
      status: 'PENDING',
    },
  });

  return {
    church: adminSetup.church,
    admin: adminSetup,
    leader,
    siervo,
    minSonido,
    minAlabanza,
    serviceType,
    service,
    todayKey,
  };
}