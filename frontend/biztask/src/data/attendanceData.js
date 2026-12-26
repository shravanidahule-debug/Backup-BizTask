/**
 * Centralized Attendance & Leave Management mock data & policy helpers.
 * Shared across Super Admin Dashboard, Employee Management, Team Management,
 * and Attendance & Leave modules.
 *
 * IMPORTANT SECURITY & ARCHITECTURE NOTES:
 * - No real check-in photos or sensitive GPS coordinates are stored in browser state.
 * - Photo access, 24-hour automatic photo deletion, GPS geofence validation,
 *   daily work report enforcement, WhatsApp reminders (7:00 PM), and ExcelJS/PDFKit
 *   report generation must be enforced and executed by the backend API.
 */

import { getTodayDateStr } from '../utils/dateTime';
import { getEmployeeMonthAttendance } from './employeeManagementData';

export const ATTENDANCE_REFERENCE_TODAY = getTodayDateStr();

export const ATTENDANCE_STATUS_OPTIONS = [
  'Present',
  'Late',
  'Absent',
  'Leave',
  'WFH',
  'Half-Day',
  'Holiday',
  'Not Checked In',
  'Weekly Off',
];

export const REQUEST_TYPES = ['Leave', 'WFH', 'Half-Day'];
export const REQUEST_STATUSES = ['Pending', 'Approved', 'Rejected'];

export const ATTENDANCE_MATRIX_CODES = {
  Present: { code: 'P', cellClass: 'bg-[#D7E8DC] text-[#1F4A2E]' },
  Late: { code: 'LT', cellClass: 'bg-[#FDE68A] text-[#78350F]' },
  Absent: { code: 'A', cellClass: 'bg-[#FBE4E4] text-[#8E2A2A]' },
  Leave: { code: 'L', cellClass: 'bg-[#F5D66F]/85 text-[#292929]' },
  WFH: { code: 'W', cellClass: 'bg-[#CBD9E6] text-[#1F3448]' },
  'Half-Day': { code: 'HD', cellClass: 'bg-[#FCE1C8] text-[#9A4A12]' },
  Holiday: { code: 'H', cellClass: 'bg-[#E5D9E9] text-[#4C1D95]' },
  'Weekly Off': { code: 'WO', cellClass: 'bg-[#E4E1E0]/85 text-[#666662]' },
  'Not Checked In': { code: 'NC', cellClass: 'bg-[#F8F8F6] text-[#52524E] border border-[#E4E1E0]' },
  Unrecorded: { code: '—', cellClass: 'bg-[#F8F8F6] text-[#8A8A85]' },
};

const POPOVER_KEY_TO_LABEL = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  leave: 'Leave',
  wfh: 'WFH',
  halfDay: 'Half-Day',
  holiday: 'Holiday',
  weekly_off: 'Weekly Off',
  upcoming: 'Unrecorded',
};

const LABEL_TO_POPOVER_KEY = {
  Present: 'present',
  Late: 'late',
  Absent: 'absent',
  Leave: 'leave',
  WFH: 'wfh',
  'Half-Day': 'halfDay',
  Holiday: 'holiday',
  'Weekly Off': 'weekly_off',
  'Not Checked In': 'upcoming',
  Unrecorded: 'upcoming',
};

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseTimeToMins(time24) {
  if (!time24 || !time24.includes(':')) return null;
  const [h, m] = time24.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

export function formatTime12hSimple(time24) {
  const mins = parseTimeToMins(time24);
  if (mins === null) return '—';
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function calculateWorkingDuration(checkIn, checkOut, status) {
  if (status === 'Leave' || status === 'Absent' || status === 'Weekly Off' || status === 'Not Checked In') {
    return '—';
  }
  const start = parseTimeToMins(checkIn);
  const end = parseTimeToMins(checkOut);
  if (start === null) return '—';
  if (end === null) return 'Active shift (checkout pending)';
  if (end <= start) return '—';
  const diff = end - start;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function formatAttendanceDate(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/**
 * Generates synchronized daily attendance records for all employees across December 2026
 * up to ATTENDANCE_REFERENCE_TODAY, respecting 24h photo retention and distinguishing
 * Not Checked In from confirmed Absent.
 */
export function buildInitialAttendanceRecords(employees) {
  const records = {};

  employees.forEach((emp, empIdx) => {
    const decData = getEmployeeMonthAttendance(emp, 2026, 11);

    decData.days.forEach(({ day, status: rawKey }) => {
      const dateStr = `2026-12-${String(day).padStart(2, '0')}`;
      if (dateStr > ATTENDANCE_REFERENCE_TODAY && rawKey !== 'weekly_off') {
        return;
      }

      let status = POPOVER_KEY_TO_LABEL[rawKey] || 'Not Checked In';

      // Ensure realistic Today (2026-12-18) coverage including a Not Checked In record
      // (without prematurely marking absent before shift cutoff rules).
      if (dateStr === ATTENDANCE_REFERENCE_TODAY && emp.id === 'EMP-1025') {
        status = 'Not Checked In';
      } else if (dateStr === ATTENDANCE_REFERENCE_TODAY && emp.id === 'EMP-1024') {
        status = 'Absent';
      } else if (dateStr === ATTENDANCE_REFERENCE_TODAY && emp.id === 'EMP-1022') {
        status = 'WFH';
      } else if (dateStr === ATTENDANCE_REFERENCE_TODAY && emp.id === 'EMP-1026') {
        status = 'Half-Day';
      } else if (dateStr === ATTENDANCE_REFERENCE_TODAY && emp.id === 'EMP-1023') {
        status = 'Leave';
      }

      const key = `${emp.id}_${dateStr}`;
      const isCheckedInStatus = status === 'Present' || status === 'WFH' || status === 'Half-Day';
      const isToday = dateStr === ATTENDANCE_REFERENCE_TODAY;

      const checkInMins = 9 * 60 + 15 + ((empIdx * 7 + day * 3) % 35);
      const checkInH = String(Math.floor(checkInMins / 60)).padStart(2, '0');
      const checkInM = String(checkInMins % 60).padStart(2, '0');
      const checkIn = isCheckedInStatus ? `${checkInH}:${checkInM}` : '';

      let checkOut = '';
      if (isCheckedInStatus) {
        if (!isToday || status === 'Half-Day') {
          const duration = status === 'Half-Day' ? 270 : 510 + ((empIdx + day) % 30);
          const outMins = checkInMins + duration;
          checkOut = `${String(Math.floor(outMins / 60)).padStart(2, '0')}:${String(outMins % 60).padStart(2, '0')}`;
        }
      }

      let photoStatus = 'not_required';
      let photoNote = 'No photo check-in applicable for this status.';
      let gpsZone = 'Not applicable';
      if (isCheckedInStatus) {
        if (isToday) {
          photoStatus = 'available';
          photoNote = 'Check-in photo available (auto-expires after 24 hours).';
          gpsZone =
            status === 'WFH'
              ? 'Authorized Remote WFH Zone · Verified'
              : 'Office Location · Verified';
        } else {
          photoStatus = 'expired';
          photoNote = 'Photo expired — Automatically deleted after the documented 24-hour retention window.';
          gpsZone =
            status === 'WFH'
              ? 'Archived Remote WFH Zone summary (raw coordinates not stored in browser)'
              : 'Archived Office Geofence verification (raw coordinates not stored in browser)';
        }
      }

      let reportStatus = 'Not Required';
      if (isCheckedInStatus) {
        if (isToday) {
          reportStatus = status === 'Half-Day' || empIdx % 3 === 0 ? 'Submitted' : 'Pending';
        } else {
          reportStatus = 'Submitted';
        }
      }

      records[key] = {
        key,
        employeeId: emp.id,
        date: dateStr,
        status,
        checkIn,
        checkOut,
        photoStatus,
        photoNote,
        gpsZone,
        reportStatus,
        confirmedPolicy: status === 'Present' || status === 'Half-Day' || status === 'Absent',
        sourceNote: status === 'Not Checked In' ? 'Awaiting check-in; not marked Absent prior to policy cutoff.' : 'Synchronized from attendance policy logs.',
      };
    });
  });

  return records;
}

/**
 * Resolves a single employee's record for any date (falling back cleanly to monthly matrix + policy rules).
 */
export function resolveAttendanceRecord(employee, dateStr, attendanceRecords) {
  const key = `${employee.id}_${dateStr}`;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();

  if (dow === 0) {
    return {
      key,
      employeeId: employee.id,
      date: dateStr,
      status: 'Weekly Off',
      checkIn: '',
      checkOut: '',
      photoStatus: 'not_required',
      photoNote: 'Scheduled Sunday weekly off.',
      gpsZone: 'Not applicable',
      reportStatus: 'Not Required',
      confirmedPolicy: true,
      sourceNote: 'Sunday weekly off.',
    };
  }

  if (attendanceRecords[key] && !(dow === 6 && attendanceRecords[key].status === 'Weekly Off')) {
    return attendanceRecords[key];
  }

  if (dateStr > ATTENDANCE_REFERENCE_TODAY) {
    return {
      key,
      employeeId: employee.id,
      date: dateStr,
      status: 'Unrecorded',
      checkIn: '',
      checkOut: '',
      photoStatus: 'not_required',
      photoNote: 'Future date — attendance has not opened yet.',
      gpsZone: 'Not applicable',
      reportStatus: 'Not Required',
      confirmedPolicy: false,
      sourceNote: 'Upcoming workday.',
    };
  }

  const monthData = getEmployeeMonthAttendance(employee, y, m - 1);
  const dayEntry = monthData.days.find((item) => item.day === d);
  const status = dow === 6 && dayEntry?.status === 'weekly_off'
    ? 'Unrecorded'
    : POPOVER_KEY_TO_LABEL[dayEntry?.status] || 'Not Checked In';
  const isWork = status === 'Present' || status === 'WFH' || status === 'Half-Day';

  return {
    key,
    employeeId: employee.id,
    date: dateStr,
    status,
    checkIn: isWork ? '09:30' : '',
    checkOut: isWork ? (status === 'Half-Day' ? '13:45' : '18:15') : '',
    photoStatus: isWork ? (dateStr === ATTENDANCE_REFERENCE_TODAY ? 'available' : 'expired') : 'not_required',
    photoNote: isWork
      ? dateStr === ATTENDANCE_REFERENCE_TODAY
        ? 'Check-in photo available (24-hour retention).'
        : 'Photo expired — Deleted after 24-hour retention period.'
      : 'No check-in photo applicable.',
    gpsZone: isWork
      ? status === 'WFH'
        ? 'Remote WFH Zone · Verified'
        : 'Office Location · Verified'
      : 'Not applicable',
    reportStatus: isWork ? 'Submitted' : 'Not Required',
    confirmedPolicy: status !== 'Not Checked In',
    sourceNote: 'Synchronized monthly record.',
  };
}

/**
 * Produces synchronized monthly calendar data for `AttendanceCalendarPopover` and `MonthlyAttendanceMatrix`,
 * overriding any day modified in shared `attendanceRecords` (e.g. approved Leave/WFH requests).
 */
export function getSyncedEmployeeMonthData(employee, year, monthIndex, attendanceRecords = {}) {
  const base = getEmployeeMonthAttendance(employee, year, monthIndex);
  const updatedDays = base.days.map((entry) => {
    const dateStr = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(entry.day).padStart(2, '0')}`;
    const override = attendanceRecords[`${employee.id}_${dateStr}`];
    const weekday = new Date(Date.UTC(year, monthIndex, entry.day)).getUTCDay();
    if (weekday === 0) {
      return { ...entry, status: 'weekly_off', recordStatus: 'Weekly Off' };
    }
    if (weekday === 6 && entry.status === 'weekly_off' && !override) {
      return { ...entry, status: 'unrecorded', recordStatus: 'Unrecorded' };
    }
    if (override) {
      if (weekday === 6 && override.status === 'Weekly Off') return { ...entry, status: 'unrecorded', recordStatus: 'Unrecorded' };
      return {
        ...entry,
        status: LABEL_TO_POPOVER_KEY[override.status] || entry.status,
        recordStatus: override.status,
      };
    }
    return {
      ...entry,
      recordStatus: POPOVER_KEY_TO_LABEL[entry.status] || 'Unrecorded',
    };
  });

  const counts = updatedDays.reduce(
    (acc, d) => {
      if (d.status === 'present') acc.present += 1;
      else if (d.status === 'absent') acc.absent += 1;
      else if (d.status === 'leave') acc.leave += 1;
      else if (d.status === 'wfh') acc.wfh += 1;
      else if (d.status === 'halfDay') acc.halfDay += 1;
      return acc;
    },
    { present: 0, absent: 0, leave: 0, wfh: 0, halfDay: 0 },
  );

  return {
    monthLabel: `${MONTH_NAMES[monthIndex]} ${year}`,
    ...counts,
    days: updatedDays,
  };
}

/**
 * Computes consistent attendance counts for both Daily Attendance KPIs and Dashboard Today's Attendance.
 */
export function computeDailyAttendanceSummary(
  employees,
  attendanceRecords,
  dateStr = ATTENDANCE_REFERENCE_TODAY,
) {
  const counts = {
    totalEmployees: employees.length,
    present: 0,
    absent: 0,
    leave: 0,
    wfh: 0,
    halfDay: 0,
    notCheckedIn: 0,
    weeklyOff: 0,
  };

  employees.forEach((emp) => {
    const rec = resolveAttendanceRecord(emp, dateStr, attendanceRecords);
    if (rec.status === 'Present' || rec.status === 'Late') counts.present += 1;
    else if (rec.status === 'Absent') counts.absent += 1;
    else if (rec.status === 'Leave') counts.leave += 1;
    else if (rec.status === 'WFH') counts.wfh += 1;
    else if (rec.status === 'Half-Day' || rec.status === 'Half Day') counts.halfDay += 1;
    else if (rec.status === 'Weekly Off') counts.weeklyOff += 1;
    else counts.notCheckedIn += 1;
  });

  const workingCount = counts.present + counts.wfh + counts.halfDay;
  const attendancePercentage =
    counts.totalEmployees > 0
      ? Math.round((workingCount / counts.totalEmployees) * 1000) / 10
      : 0;

  const dashboardDistribution = [
    { key: 'present', label: 'Present', count: counts.present, color: '#292929', badgeBg: '#E4E1E0' },
    { key: 'wfh', label: 'WFH', count: counts.wfh, color: '#7FA3C7', badgeBg: '#CBD9E6' },
    { key: 'halfDay', label: 'Half-Day', count: counts.halfDay, color: '#D8B342', badgeBg: '#F5D66F' },
    { key: 'leave', label: 'Leave', count: counts.leave, color: '#B49BC4', badgeBg: '#E5D9E9' },
    { key: 'absent', label: 'Absent', count: counts.absent, color: '#C9B896', badgeBg: '#E7DDC5' },
  ];

  return {
    ...counts,
    workingCount,
    attendancePercentage,
    dashboardDistribution,
  };
}

export function enumerateDatesInRange(startDate, endDate) {
  const result = [];
  if (!startDate || !endDate || endDate < startDate) return result;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  let cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  while (cur <= end && result.length < 31) {
    result.push(cur.toISOString().slice(0, 10));
    cur = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate() + 1));
  }
  return result;
}

export const INITIAL_LEAVE_WFH_REQUESTS = [
  {
    id: 'REQ-901',
    employeeId: 'EMP-1025',
    employeeName: 'Arjun Kapoor',
    department: 'Sales & BD',
    requestType: 'WFH',
    startDate: '2026-12-18',
    endDate: '2026-12-18',
    reason: 'Coordinating morning client calls from Pune field location.',
    submittedDate: '2026-12-17',
    status: 'Pending',
    decisionReason: '',
    reviewedBy: '',
    reviewedAt: '',
  },
  {
    id: 'REQ-902',
    employeeId: 'EMP-1021',
    employeeName: 'Karan Nair',
    department: 'Creative & Content',
    requestType: 'Leave',
    startDate: '2026-12-22',
    endDate: '2026-12-23',
    reason: 'Planned family travel; Brand Studio creative coverage handed off.',
    submittedDate: '2026-12-16',
    status: 'Pending',
    decisionReason: '',
    reviewedBy: '',
    reviewedAt: '',
  },
  {
    id: 'REQ-903',
    employeeId: 'EMP-1026',
    employeeName: 'Sneha Kulkarni',
    department: 'Finance & Admin',
    requestType: 'Half-Day',
    startDate: '2026-12-21',
    endDate: '2026-12-21',
    reason: 'Personal bank documentation appointment in the second half.',
    submittedDate: '2026-12-17',
    status: 'Pending',
    decisionReason: '',
    reviewedBy: '',
    reviewedAt: '',
  },
  {
    id: 'REQ-904',
    employeeId: 'EMP-1022',
    employeeName: 'Meera Iyer',
    department: 'Platform Ops',
    requestType: 'WFH',
    startDate: '2026-12-18',
    endDate: '2026-12-18',
    reason: 'Scheduled early-morning Verve onboarding validation sync.',
    submittedDate: '2026-12-16',
    status: 'Approved',
    decisionReason: 'Approved by Siddharth Rao.',
    reviewedBy: 'Siddharth Rao',
    reviewedAt: 'Dec 17, 2026 · 04:00 PM',
  },
  {
    id: 'REQ-905',
    employeeId: 'EMP-1024',
    employeeName: 'Rohan Desai',
    department: 'Growth Marketing',
    requestType: 'Leave',
    startDate: '2026-12-19',
    endDate: '2026-12-19',
    reason: 'Short notice leave request during Harbor Health audit window.',
    submittedDate: '2026-12-17',
    status: 'Rejected',
    decisionReason: 'Critical client audit delivery scheduled; rescheduled leave to next week.',
    reviewedBy: 'Aarav Mehta',
    reviewedAt: 'Dec 17, 2026 · 06:30 PM',
  },
];
