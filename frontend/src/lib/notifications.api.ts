import { api } from './api';

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  metadata: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export async function listNotifications(): Promise<{
  notifications: AppNotification[];
  unreadCount: number;
}> {
  const { data } = await api.get<{
    notifications: AppNotification[];
    unreadCount: number;
  }>('/notifications');
  return data;
}

export async function markNotificationRead(id: string): Promise<void> {
  await api.patch(`/notifications/${id}/read`);
}

export async function markAllNotificationsRead(): Promise<void> {
  await api.post('/notifications/read-all');
}
export async function clearReadNotifications(): Promise<{ deleted: number }> {
  const { data } = await api.delete<{ deleted: number }>('/notifications/read');
  return data;
}