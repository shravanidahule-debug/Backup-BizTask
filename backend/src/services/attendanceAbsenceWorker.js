import crypto from 'node:crypto';
import pool from '../config/postgres.js';
import { emitDomainEvent, SOCKET_EVENTS } from './socketService.js';
import {
  addDaysToDateStr,
  getOrgNowTime,
  getOrgToday,
  getWeekdayNumber,
  isValidDateString,
  ORG_TIMEZONE,
} from '../utils/orgDateTime.js';

let workerInterval = null;
let policyInitialized = null;

export function getAttendancePolicyConfig() {
  const workingDaysRaw = process.env.ATTENDANCE_WORKING_DAYS || '1,2,3,4,5,6';
  const workingDays = new Set(
    workingDaysRaw
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
  );
  if (workingDays.size === 0) {
    [1, 2, 3, 4, 5].forEach((day) => workingDays.add(day));
  }
  workingDays.delete(0);
  workingDays.add(6);
  return {
    timezone: ORG_TIMEZONE,
    lateCutoff: process.env.ATTENDANCE_LATE_CUTOFF || '09:45',
    absentCutoff: process.env.ATTENDANCE_ABSENT_CUTOFF || '18:00',
    workingDays: workingDays.size > 0 ? workingDays : new Set([1, 2, 3, 4, 5, 6]),
  };
}

export async function ensureAttendancePolicyTables() {
  if (!policyInitialized) {
    policyInitialized = pool.query(`
      CREATE TABLE IF NOT EXISTS organization_holidays (
        id TEXT PRIMARY KEY,
        holiday_date DATE UNIQUE NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS attendance_corrections (
        id TEXT PRIMARY KEY,
        employee_code TEXT NOT NULL,
        attendance_date DATE NOT NULL,
        previous_status TEXT NOT NULL,
        corrected_status TEXT NOT NULL,
        reason TEXT NOT NULL,
        corrected_by UUID REFERENCES users(id) ON DELETE SET NULL,
        corrected_by_name TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS attendance_corrections_emp_date_idx
        ON attendance_corrections (employee_code, attendance_date DESC);
    `);
  }
  return policyInitialized;
}

/**
 * Idempotently reconciles completed working days (and today if past ATTENDANCE_ABSENT_CUTOFF)
 * and marks employees with no attendance record and no approved leave/WFH as Absent.
 * Never marks future dates, weekends, or holidays Absent.
 */
export async function runAbsenceReconciliation({ lookbackDays = 7, targetDates = null } = {}) {
  await ensureAttendancePolicyTables();
  const policy = getAttendancePolicyConfig();
  const today = getOrgToday();
  const nowTime = getOrgNowTime();

  const candidateDates = Array.isArray(targetDates) && targetDates.length
    ? targetDates.filter((d) => isValidDateString(d) && d <= today)
    : (() => {
        const list = [];
        for (let i = lookbackDays; i >= 1; i -= 1) {
          list.push(addDaysToDateStr(today, -i));
        }
        if (nowTime >= policy.absentCutoff) {
          list.push(today);
        }
        return list;
      })();

  if (candidateDates.length === 0) return { markedCount: 0, checkedDates: [] };

  const holidayRes = await pool.query(
    `SELECT holiday_date FROM organization_holidays WHERE holiday_date = ANY($1::date[])`,
    [candidateDates],
  );
  const holidaySet = new Set(
    holidayRes.rows.map((r) => {
      const d = r.holiday_date;
      if (d instanceof Date) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      return String(d).slice(0, 10);
    }),
  );

  const workingDates = candidateDates.filter((d) => {
    if (d === today && nowTime < policy.absentCutoff) return false;
    if (holidaySet.has(d)) return false;
    const dow = getWeekdayNumber(d);
    return policy.workingDays.has(dow);
  });

  if (workingDates.length === 0) return { markedCount: 0, checkedDates: [] };

  const empRes = await pool.query(
    `SELECT employee_code, user_id, team_id, joining_date
     FROM employees
     WHERE COALESCE(status, 'Active') IN ('Active', 'On Probation')`,
  );
  if (!empRes.rowCount) return { markedCount: 0, checkedDates: workingDates };

  let markedCount = 0;
  for (const dateStr of workingDates) {
    // Load approved leaves/WFH covering dateStr
    const leaveRes = await pool.query(
      `SELECT employee_code, request_type
       FROM leave_wfh_requests
       WHERE status = 'Approved' AND start_date <= $1::date AND end_date >= $1::date`,
      [dateStr],
    );
    const leaveMap = new Map(leaveRes.rows.map((r) => [r.employee_code, r.request_type]));

    // Load existing attendance records for dateStr
    const existingRes = await pool.query(
      `SELECT employee_code FROM attendance_records WHERE attendance_date = $1::date`,
      [dateStr],
    );
    const existingSet = new Set(existingRes.rows.map((r) => r.employee_code));

    for (const emp of empRes.rows) {
      if (existingSet.has(emp.employee_code)) continue;
      if (emp.joining_date) {
        const joinStr =
          emp.joining_date instanceof Date
            ? `${emp.joining_date.getFullYear()}-${String(emp.joining_date.getMonth() + 1).padStart(2, '0')}-${String(emp.joining_date.getDate()).padStart(2, '0')}`
            : String(emp.joining_date).slice(0, 10);
        if (joinStr > dateStr) continue;
      }

      const approvedType = leaveMap.get(emp.employee_code);
      const status = approvedType || 'Absent';
      const workMode = approvedType === 'WFH' ? 'WFH' : approvedType === 'Leave' ? 'Leave' : 'Office';
      const notes = approvedType
        ? `Automatically synced from approved ${approvedType} request.`
        : `Automatically marked Absent after ${policy.absentCutoff} (${policy.timezone}) with no check-in or approved leave.`;

      const insertRes = await pool.query(
        `INSERT INTO attendance_records (id, employee_code, user_id, attendance_date, work_mode, status, notes)
         VALUES ($1, $2, $3, $4::date, $5, $6, $7)
         ON CONFLICT (employee_code, attendance_date) DO NOTHING
         RETURNING id`,
        [crypto.randomUUID(), emp.employee_code, emp.user_id, dateStr, workMode, status, notes],
      );
      if (insertRes.rowCount) {
        markedCount += 1;
        if (status === 'Absent') {
          emitDomainEvent({
            eventType: SOCKET_EVENTS.ATTENDANCE_MARKED_ABSENT,
            entityId: insertRes.rows[0].id,
            actorUserId: null,
            rooms: [
              'org:management',
              'role:team_lead',
              `employee:${emp.employee_code}`,
              ...(emp.team_id ? [`team:${emp.team_id}`] : []),
            ],
            scope: { employeeId: emp.employee_code, date: dateStr },
            summary: { employeeId: emp.employee_code, date: dateStr, status: 'Absent' },
          });
        }
      }
    }
  }

  return { markedCount, checkedDates: workingDates };
}

export function startAttendanceAbsenceWorker() {
  if (workerInterval) return;
  const runSafe = () => {
    runAbsenceReconciliation({ lookbackDays: 3 }).catch((err) => {
      console.error('Attendance absence reconciliation error:', err.message);
    });
  };
  setTimeout(runSafe, 10_000).unref();
  workerInterval = setInterval(runSafe, 15 * 60 * 1000);
  workerInterval.unref();
}
