import { prisma } from '../../lib/prisma.js';

const READ_RETENTION_MS = 14 * 24 * 60 * 60 * 1000; // 14 días
const MAX_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;  // 30 días
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;         // Máximo 1 limpieza por hora por iglesia

const lastCleanupByChurch = new Map<string, number>();

export async function pruneOldNotifications(churchId: string, force = false): Promise<void> {
  const now = Date.now();
  const last = lastCleanupByChurch.get(churchId) ?? 0;
  if (!force && now - last < CLEANUP_INTERVAL_MS) return;

  lastCleanupByChurch.set(churchId, now);
  const readCutoff = new Date(now - READ_RETENTION_MS);
  const maxCutoff = new Date(now - MAX_RETENTION_MS);

  await prisma.notification.deleteMany({
    where: {
      churchId,
      OR: [
        { createdAt: { lt: maxCutoff } },
        { readAt: { not: null, lt: readCutoff } },
      ],
    },
  });
}

export async function listUserNotifications(churchId: string, userId: string) {
  await pruneOldNotifications(churchId);

  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { churchId, userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    }),
    prisma.notification.count({
      where: { churchId, userId, readAt: null },
    }),
  ]);

  return { notifications, unreadCount };
}

export async function markNotificationRead(churchId: string, userId: string, id: string) {
  await prisma.notification.updateMany({
    where: { id, churchId, userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { success: true };
}

export async function markAllNotificationsRead(churchId: string, userId: string) {
  await prisma.notification.updateMany({
    where: { churchId, userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { success: true };
}

export async function clearReadNotifications(churchId: string, userId: string) {
  const res = await prisma.notification.deleteMany({
    where: { churchId, userId, readAt: { not: null } },
  });
  return { success: true, deleted: res.count };
}