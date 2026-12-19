import { prisma } from '../../lib/prisma.js';

export async function listUserNotifications(churchId: string, userId: string) {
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