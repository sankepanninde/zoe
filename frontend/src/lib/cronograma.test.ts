import { describe, expect, it } from 'vitest';
import {
  buildMonthGrid,
  computeServiceCoverage,
  getMonthDateBounds,
  getServiceShift,
  isSafeHttpUrl,
  mondayOf,
  parseMinutes,
  shortTime,
} from './cronograma';
import type { PositionRequirement } from './services.api';
import type { Service } from '@/types';

function makeService(overrides?: Partial<Service>): Service {
  return {
    id: 'svc-1',
    churchId: 'ch-1',
    serviceTypeId: 'st-1',
    serviceType: { id: 'st-1', name: 'Culto Dominical', color: '#3B82F6', icon: null },
    title: 'Culto 1',
    date: '2026-11-15T12:00:00.000Z',
    startTime: '08:00',
    endTime: '10:00',
    status: 'PENDING',
    assignments: [],
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('cronograma helpers', () => {
  it('buildMonthGrid genera semanas completas empezando en lunes y marca el mes activo', () => {
    const cells = buildMonthGrid(2026, 10); // Noviembre 2026 (empieza domingo)
    expect(cells.length % 7).toBe(0);
    expect(cells[0]?.dateKey).toBe('2026-10-26'); // lunes previo
    expect(cells[0]?.inCurrentMonth).toBe(false);

    const inMonth = cells.filter((c) => c.inCurrentMonth);
    expect(inMonth).toHaveLength(30);
    expect(inMonth[0]?.dateKey).toBe('2026-11-01');
    expect(inMonth[29]?.dateKey).toBe('2026-11-30');
  });

  it('calcula límites de mes, lunes de la semana, turno y minutos', () => {
    expect(getMonthDateBounds(2026, 1)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    const mon = mondayOf('2026-11-15'); // domingo
    expect(mon.getDay()).toBe(1);
    expect(shortTime('07:30:00')).toBe('07:30');
    expect(parseMinutes('09:45')).toBe(585);
    expect(getServiceShift('13:59')).toBe('MORNING');
    expect(getServiceShift('14:00')).toBe('AFTERNOON');
  });

  it('isSafeHttpUrl acepta http/https y bloquea javascript/data/texto inválido', () => {
    expect(isSafeHttpUrl('https://ejemplo.com/setlist')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:3000')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,hola')).toBe(false);
    expect(isSafeHttpUrl('/ruta-relativa')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
  });

  it('computeServiceCoverage descuenta rechazados y no marca completo si hay rechazo sin requisitos', () => {
    const reqs: PositionRequirement[] = [
      {
        id: 'r1',
        serviceTypeId: 'st-1',
        serviceType: { id: 'st-1', name: 'Culto Dominical', color: '#3B82F6', icon: null },
        shift: 'MORNING',
        position: 'FOH',
        count: 2,
      },
    ];

    const partial = makeService({
      assignments: [
        {
          id: 'a1',
          serviceId: 'svc-1',
          userId: 'u1',
          position: 'FOH',
          status: 'CONFIRMED',
          user: { id: 'u1', name: 'Ana', email: 'ana@test.com' },
        },
        {
          id: 'a2',
          serviceId: 'svc-1',
          userId: 'u2',
          position: 'Monitores',
          status: 'REJECTED',
          user: { id: 'u2', name: 'Luis', email: 'luis@test.com' },
        },
      ],
    });

    const covWithReq = computeServiceCoverage(partial, reqs);
    expect(covWithReq).toEqual({
      assignedCount: 1,
      confirmedCount: 1,
      pendingCount: 0,
      rejectedCount: 1,
      requiredCount: 2,
      isComplete: false,
    });

    // Sin requisitos configurados: aunque haya 1 asignado, un rechazo impide marcarlo completo
    const covNoReq = computeServiceCoverage(partial, []);
    expect(covNoReq.isComplete).toBe(false);
    expect(covNoReq.rejectedCount).toBe(1);
  });
});