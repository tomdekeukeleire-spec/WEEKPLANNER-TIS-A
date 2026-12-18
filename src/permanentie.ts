import { Task, TeamMember } from './types';

export interface PermanentieRotation {
  id: string;
  effectiveFrom: string; // YYYY-MM-DD
  memberIds: string[];
  anchorMemberId: string;
  note?: string;
}

export interface PermanentieOverride {
  workDate: string; // YYYY-MM-DD
  originalMemberId: string;
  assignedMemberId: string;
  note?: string;
  updatedBy?: string;
}

export interface PermanentieAssignment {
  date: string;
  originalMemberId: string;
  assignedMemberId: string;
  isOverridden: boolean;
  note?: string;
  startTime: string;
  endTime: string;
}

export interface PermanentieConflict {
  date: string;
  memberId: string;
  memberName: string;
  kind: 'FULL' | 'HALF';
  leaveDescription: string;
  startTime: string;
  endTime: string;
}

export function parseLocalIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function toIsoDateStr(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function isWeekday(dateStr: string): boolean {
  const day = parseLocalIsoDate(dateStr).getDay();
  return day >= 1 && day <= 5;
}

export function getFirstWeekdayOnOrAfter(dateStr: string): string {
  const cur = parseLocalIsoDate(dateStr);
  while (cur.getDay() === 0 || cur.getDay() === 6) {
    cur.setDate(cur.getDate() + 1);
  }
  return toIsoDateStr(cur);
}

// Telt het aantal werkdagen (ma-vr) tussen twee datums (start = 0)
export function countWeekdaysDiff(startDateStr: string, targetDateStr: string): number {
  const start = parseLocalIsoDate(startDateStr);
  const target = parseLocalIsoDate(targetDateStr);
  if (target.getTime() === start.getTime()) return 0;

  const forward = target > start;
  const cur = new Date(start.getTime());
  let count = 0;

  if (forward) {
    while (cur < target) {
      cur.setDate(cur.getDate() + 1);
      const day = cur.getDay();
      if (day >= 1 && day <= 5) count++;
    }
    return count;
  } else {
    while (cur > target) {
      const day = cur.getDay();
      if (day >= 1 && day <= 5) count--;
      cur.setDate(cur.getDate() - 1);
    }
    return count;
  }
}

export function getPermanentieTimes(dateStr: string): { startTime: string; endTime: string } {
  const day = parseLocalIsoDate(dateStr).getDay();
  return {
    startTime: '16:00',
    endTime: day === 5 ? '16:30' : '17:00'
  };
}

export function getBasePermanentieMemberId(
  dateStr: string,
  rotations: PermanentieRotation[]
): string | null {
  if (!isWeekday(dateStr) || rotations.length === 0) return null;

  const sorted = [...rotations].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

  let active = sorted[0];
  for (const r of sorted) {
    if (r.effectiveFrom <= dateStr) {
      active = r;
    } else {
      break;
    }
  }

  if (!active || !active.memberIds || active.memberIds.length === 0) return null;

  const anchorDate = getFirstWeekdayOnOrAfter(active.effectiveFrom);
  const anchorIdx = Math.max(0, active.memberIds.indexOf(String(active.anchorMemberId)));
  const diff = countWeekdaysDiff(anchorDate, dateStr);
  const len = active.memberIds.length;
  const targetIdx = (((anchorIdx + diff) % len) + len) % len;

  return String(active.memberIds[targetIdx]);
}

export function getPermanentieForDate(
  dateStr: string,
  rotations: PermanentieRotation[],
  overrides: PermanentieOverride[]
): PermanentieAssignment | null {
  if (!isWeekday(dateStr)) return null;

  const baseMemberId = getBasePermanentieMemberId(dateStr, rotations);
  const override = overrides.find((o) => o.workDate === dateStr);
  const { startTime, endTime } = getPermanentieTimes(dateStr);

  if (override) {
    return {
      date: dateStr,
      originalMemberId: String(override.originalMemberId || baseMemberId || ''),
      assignedMemberId: String(override.assignedMemberId),
      isOverridden: String(override.assignedMemberId) !== String(override.originalMemberId || baseMemberId),
      note: override.note,
      startTime,
      endTime
    };
  }

  if (!baseMemberId) return null;

  return {
    date: dateStr,
    originalMemberId: baseMemberId,
    assignedMemberId: baseMemberId,
    isOverridden: false,
    startTime,
    endTime
  };
}

function parseTimeDec(t?: string): number {
  if (!t || !t.includes(':')) return 0;
  const [h, m] = t.split(':').map(Number);
  return h + (m || 0) / 60;
}

export function getPermanentieConflictForDate(
  dateStr: string,
  rotations: PermanentieRotation[],
  overrides: PermanentieOverride[],
  tasks: Task[],
  teamMembers: TeamMember[]
): PermanentieConflict | null {
  const assignment = getPermanentieForDate(dateStr, rotations, overrides);
  if (!assignment) return null;

  // Alleen Afwezig, Verlof of Ziekte kan een conflict geven (gewone taken nooit)
  const leaveTasks = tasks.filter(
    (t) =>
      t.date === dateStr &&
      String(t.teamMemberId) === String(assignment.assignedMemberId) &&
      t.status === 'active' &&
      (t.subject === 'Afwezig' || t.subject === 'Verlof' || t.subject === 'Ziekte')
  );

  if (leaveTasks.length === 0) return null;

  const permStart = parseTimeDec(assignment.startTime); // 16.0
  const permEnd = parseTimeDec(assignment.endTime);     // 16.5 of 17.0

  const member = teamMembers.find((m) => String(m.id) === String(assignment.assignedMemberId));
  const memberName = member?.name || 'Onbekend teamlid';

  // 1. Echt conflict: Afwezig/Verlof/Ziekte overlapt daadwerkelijk met 16:00-17:00 (vr 16:30)
  const overlappingLeave = leaveTasks.find((t) => {
    const s = parseTimeDec(t.startTime);
    const e = parseTimeDec(t.endTime);
    return s < permEnd && e > permStart;
  });

  if (overlappingLeave) {
    return {
      date: dateStr,
      memberId: assignment.assignedMemberId,
      memberName,
      kind: 'FULL',
      leaveDescription: overlappingLeave.description || overlappingLeave.subject || 'Afwezig',
      startTime: assignment.startTime,
      endTime: assignment.endTime
    };
  }

  // 2. Mogelijk conflict: ALLEEN als het een onbekende halve dag ('H') uit de Google Sheet is
  // (Handmatig ingepland verlof zoals dokterbezoek 14:00-15:00 heeft wél bekende uren en geeft dus GEEN conflict!)
  const sheetHalfDay = leaveTasks.find(
    (t) =>
      (t.description || '').toLowerCase().includes('halve dag') &&
      (t.description || '').toLowerCase().includes('google sheet')
  );

  if (sheetHalfDay) {
    return {
      date: dateStr,
      memberId: assignment.assignedMemberId,
      memberName,
      kind: 'HALF',
      leaveDescription: sheetHalfDay.description || 'Halve dag afwezig (Google Sheet)',
      startTime: assignment.startTime,
      endTime: assignment.endTime
    };
  }

  return null;
}

// Geeft de resterende werkdagen (vandaag t/m vrijdag) van de lopende week terug
export function getCurrentWeekWeekdays(referenceDate?: Date): string[] {
  const now = referenceDate ? new Date(referenceDate.getTime()) : new Date();
  const todayStr = toIsoDateStr(now);
  const day = now.getDay(); // 0=zo, 1=ma ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);

  const days: string[] = [];
  for (let i = 0; i < 5; i++) {
    const d = new Date(monday.getTime());
    d.setDate(monday.getDate() + i);
    const iso = toIsoDateStr(d);
    if (iso >= todayStr) {
      days.push(iso);
    }
  }
  return days;
}
