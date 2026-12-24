import type { PositionRequirement } from '@/lib/services.api';
import type { Service, ServiceAssignment } from '@/types';

export const SONIDO_POSITIONS = [
  'FOH',
  'Monitores',
  'Streaming',
  'Microfonía',
  'Consola Broadcast',
  'Auxiliar de Sonido',
] as const;

export const DIAS_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

export const ESTADO_ASIGNACION_TXT: Record<ServiceAssignment['status'], string> = {
  PENDING: 'Pendiente',
  CONFIRMED: 'Confirmado',
  REJECTED: 'Rechazado',
};

export const ESTADO_SERVICIO_TXT: Record<Service['status'], string> = {
  PENDING: 'Por confirmar',
  CONFIRMED: 'Confirmado',
  CANCELLED: 'Cancelado',
};

const pad = (n: number) => String(n).padStart(2, '0');

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function dayOfWeekMondayFirst(d: Date): number {
  return (d.getDay() + 6) % 7;
}

export function mondayOf(dateKey: string): Date {
  const d = new Date(`${dateKey}T00:00:00`);
  return addDays(d, -dayOfWeekMondayFirst(d));
}

export function serviceDateKey(s: Pick<Service, 'date'>): string {
  return s.date.slice(0, 10);
}

export function shortTime(t: string): string {
  return t.slice(0, 5);
}

export function parseMinutes(t: string): number {
  const [h, m] = shortTime(t).split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function formatEsDate(dateKey: string, opts: Intl.DateTimeFormatOptions): string {
  return new Date(`${dateKey}T00:00:00`).toLocaleDateString('es-CO', opts);
}

export function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

export function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getMonthDateBounds(year: number, monthIndex: number): { from: string; to: string } {
  const first = new Date(year, monthIndex, 1);
  const last = new Date(year, monthIndex + 1, 0);
  return { from: isoDate(first), to: isoDate(last) };
}

export interface MonthCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

export function buildMonthGrid(year: number, monthIndex: number): MonthCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const offset = dayOfWeekMondayFirst(firstOfMonth);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;

  const cells: MonthCell[] = [];
  const startCellDate = addDays(firstOfMonth, -offset);

  for (let i = 0; i < totalCells; i++) {
    const d = addDays(startCellDate, i);
    cells.push({
      dateKey: isoDate(d),
      dayNumber: d.getDate(),
      inCurrentMonth: d.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function getServiceShift(startTime: string): 'MORNING' | 'AFTERNOON' {
  const hour = parseInt(shortTime(startTime).split(':')[0] ?? '0', 10);
  return hour < 14 ? 'MORNING' : 'AFTERNOON';
}

export interface ServiceCoverage {
  assignedCount: number;
  confirmedCount: number;
  pendingCount: number;
  rejectedCount: number;
  requiredCount: number;
  isComplete: boolean;
}

export function computeServiceCoverage(
  service: Service,
  requirements: ReadonlyArray<PositionRequirement>
): ServiceCoverage {
  const shift = getServiceShift(service.startTime);
  const shiftReqs = requirements.filter(
    (r) => r.serviceTypeId === service.serviceTypeId && r.shift === shift
  );
  const reqs =
    shiftReqs.length > 0
      ? shiftReqs
      : shift === 'AFTERNOON'
        ? requirements.filter(
            (r) => r.serviceTypeId === service.serviceTypeId && r.shift === 'MORNING'
          )
        : [];
  const requiredCount = reqs.reduce((sum, r) => sum + r.count, 0);

  const activeAssignments = service.assignments.filter((a) => a.status !== 'REJECTED');
  const assignedCount = activeAssignments.length;
  const confirmedCount = service.assignments.filter((a) => a.status === 'CONFIRMED').length;
  const pendingCount = service.assignments.filter((a) => a.status === 'PENDING').length;
  const rejectedCount = service.assignments.filter((a) => a.status === 'REJECTED').length;

  const isComplete =
    requiredCount > 0
      ? assignedCount >= requiredCount && rejectedCount === 0
      : assignedCount > 0 && rejectedCount === 0;

  return {
    assignedCount,
    confirmedCount,
    pendingCount,
    rejectedCount,
    requiredCount,
    isComplete,
  };
}