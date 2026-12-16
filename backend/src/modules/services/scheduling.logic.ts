export type BlockRepeat = 'NINGUNA' | 'MENSUAL' | 'ANUAL';

export interface AvailabilityBlockRule {
  userId: string;
  desde: Date | string;
  hasta: Date | string;
  repite: BlockRepeat | null | undefined;
  motivo?: string | null;
}

export interface ServiceTimeSlot {
  id: string;
  dateKey: string;
  startTime: string;
  endTime: string;
}

export interface CandidateMember {
  id: string;
  name: string;
  ministries: Array<{
    ministryId: string;
    isLeader: boolean;
    position: string | null;
    ministry: { id: string; name: string };
  }>;
}

export function toUtcDateKey(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

export function getDateKeyInTimeZone(date: Date, timeZone = 'America/Bogota'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function iterateDateKeys(desde: string, hasta: string): string[] {
  const result: string[] = [];
  const start = new Date(`${desde}T12:00:00.000Z`);
  const end = new Date(`${hasta}T12:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return result;
  }

  const cursor = new Date(start);
  let guard = 0;
  while (cursor <= end && guard <= 366) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard++;
  }
  return result;
}

export function isDateBlockedByRules(
  dateKey: string,
  blocks: ReadonlyArray<Pick<AvailabilityBlockRule, 'desde' | 'hasta' | 'repite'>>
): boolean {
  const month = dateKey.slice(5, 7);
  const day = dateKey.slice(8, 10);

  for (const block of blocks) {
    const startKey = toUtcDateKey(block.desde);
    const endKey = toUtcDateKey(block.hasta);
    const repite = block.repite ?? 'NINGUNA';

    if (repite === 'NINGUNA') {
      if (dateKey >= startKey && dateKey <= endKey) return true;
    } else if (repite === 'MENSUAL') {
      if (dateKey >= startKey && startKey.slice(8, 10) === day) return true;
    } else if (repite === 'ANUAL') {
      if (
        dateKey >= startKey &&
        startKey.slice(5, 7) === month &&
        startKey.slice(8, 10) === day
      ) {
        return true;
      }
    }
  }
  return false;
}

export function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.slice(0, 5).split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function hasTimeOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  const startA = parseTimeToMinutes(aStart);
  const endA = parseTimeToMinutes(aEnd);
  const startB = parseTimeToMinutes(bStart);
  const endB = parseTimeToMinutes(bEnd);
  return startA < endB && startB < endA;
}

export function getShiftForStartTime(startTime: string): 'MORNING' | 'AFTERNOON' {
  const hour = parseInt(startTime.split(':')[0] ?? '0', 10);
  return hour < 14 ? 'MORNING' : 'AFTERNOON';
}

export function normalizePositionName(p: string): string {
  return p
    .toLowerCase()
    .split('(')[0]!
    .trim()
    .replace(/\s+/g, ' ');
}

export function positionMatches(required: string, userPosition: string | null): boolean {
  if (!userPosition) return false;
  const req = normalizePositionName(required);
  const user = normalizePositionName(userPosition);
  if (!req || !user) return false;
  return user === req || user.includes(req) || req.includes(user);
}

export interface SlotRankingContext {
  service: ServiceTimeSlot;
  requiredPosition: string;
  targetMinistryId?: string | null;
  ignorePosition?: boolean;
  alreadyAssignedInService: ReadonlySet<string>;
  unavailableDayKeys: ReadonlySet<string>;
  unavailableServiceKeys: ReadonlySet<string>;
  blocksByUser: ReadonlyMap<string, AvailabilityBlockRule[]>;
  userSlotsByDate: ReadonlyMap<string, ServiceTimeSlot[]>;
  monthlyCount: ReadonlyMap<string, number>;
  historicalCount: ReadonlyMap<string, number>;
}

export function evaluateCandidateAvailability(
  userId: string,
  service: ServiceTimeSlot,
  ctx: Pick<
    SlotRankingContext,
    | 'alreadyAssignedInService'
    | 'unavailableDayKeys'
    | 'unavailableServiceKeys'
    | 'blocksByUser'
    | 'userSlotsByDate'
  >
): { available: boolean; reason: 'ASSIGNED' | 'BLOCKED' | 'DAY_OFF' | 'SERVICE_OFF' | 'OVERLAP' | null } {
  if (ctx.alreadyAssignedInService.has(userId)) {
    return { available: false, reason: 'ASSIGNED' };
  }
  if (ctx.unavailableServiceKeys.has(`${userId}|${service.id}`)) {
    return { available: false, reason: 'SERVICE_OFF' };
  }
  if (ctx.unavailableDayKeys.has(`${userId}|${service.dateKey}`)) {
    return { available: false, reason: 'DAY_OFF' };
  }
  const userBlocks = ctx.blocksByUser.get(userId);
  if (userBlocks && isDateBlockedByRules(service.dateKey, userBlocks)) {
    return { available: false, reason: 'BLOCKED' };
  }
  const otherSlots = ctx.userSlotsByDate.get(`${userId}|${service.dateKey}`) ?? [];
  for (const slot of otherSlots) {
    if (
      slot.id !== service.id &&
      hasTimeOverlap(service.startTime, service.endTime, slot.startTime, slot.endTime)
    ) {
      return { available: false, reason: 'OVERLAP' };
    }
  }
  return { available: true, reason: null };
}

export function rankCandidatesForSlot<T extends CandidateMember>(
  users: ReadonlyArray<T>,
  ctx: SlotRankingContext
): T[] {
  return users
    .filter((u) => {
      const check = evaluateCandidateAvailability(u.id, ctx.service, ctx);
      if (!check.available) return false;

      if (ctx.targetMinistryId) {
        const belongs = u.ministries.some(
          (um) =>
            um.ministryId === ctx.targetMinistryId &&
            (ctx.ignorePosition || positionMatches(ctx.requiredPosition, um.position))
        );
        if (!belongs) return false;
      } else if (!ctx.ignorePosition) {
        const hasAnyMatch = u.ministries.some((um) =>
          positionMatches(ctx.requiredPosition, um.position)
        );
        if (!hasAnyMatch) return false;
      }

      return u.ministries.some((um) =>
        positionMatches(ctx.requiredPosition, um.position)
      );
    })
    .sort((a, b) => {
      const mA = ctx.monthlyCount.get(a.id) ?? 0;
      const mB = ctx.monthlyCount.get(b.id) ?? 0;
      if (mA !== mB) return mA - mB;

      const hA = ctx.historicalCount.get(a.id) ?? 0;
      const hB = ctx.historicalCount.get(b.id) ?? 0;
      if (hA !== hB) return hA - hB;

      return a.name.localeCompare(b.name);
    });
}