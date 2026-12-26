import crypto from 'node:crypto';
import pool from '../config/postgres.js';
import { parseCoordinate, verifyOfficeGeofence } from '../utils/officeGeofence.js';
import { recordActivity } from '../services/activityLogService.js';
import { notifyAdmins, notifyEmployeeCode } from '../services/notificationService.js';
import { awardPerformancePoints } from '../services/performanceService.js';
import {
  deleteTemporarySelfie,
  getTemporarySelfie,
  saveTemporarySelfie,
} from '../services/selfieStorageService.js';
import { emitDomainEvent, SOCKET_EVENTS } from '../services/socketService.js';
import {
  ensureAttendancePolicyTables,
  runAbsenceReconciliation,
} from '../services/attendanceAbsenceWorker.js';
import {
  enumerateDateRange,
  formatPgDate,
  getOrgNowTime,
  getOrgToday,
  isPastDateInOrg,
  isValidDateString,
  ORG_TIMEZONE,
} from '../utils/orgDateTime.js';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

let initialized;

export const initializeAttendanceTables = () =>
(initialized ||= pool.query(`
    CREATE TABLE IF NOT EXISTS attendance_records (
      id UUID PRIMARY KEY,
      employee_code TEXT NOT NULL,
      user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      account_role TEXT NOT NULL DEFAULT 'employee',
      attendance_date DATE NOT NULL,
      work_mode TEXT NOT NULL DEFAULT 'Present',
      status TEXT NOT NULL DEFAULT 'Present',
      check_in_at TIMESTAMPTZ,
      check_out_at TIMESTAMPTZ,
      check_in_time TEXT,
      check_out_time TEXT,
      gps_lat DOUBLE PRECISION,
      gps_lng DOUBLE PRECISION,
      gps_accuracy DOUBLE PRECISION,
      distance_meters DOUBLE PRECISION,
      geofence_verified BOOLEAN NOT NULL DEFAULT FALSE,
      network_verified BOOLEAN NOT NULL DEFAULT FALSE,
      network_ip TEXT,
      network_note TEXT,
      selfie_id TEXT,
      selfie_expires_at TIMESTAMPTZ,
      report_submitted BOOLEAN NOT NULL DEFAULT FALSE,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (employee_code, attendance_date)
    );
    CREATE INDEX IF NOT EXISTS attendance_records_date_idx ON attendance_records (attendance_date DESC);
    ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS account_role TEXT NOT NULL DEFAULT 'employee';
    UPDATE attendance_records a SET account_role = u.role
      FROM users u WHERE a.user_id = u.id AND a.account_role = 'employee' AND u.role <> 'employee';

    CREATE TABLE IF NOT EXISTS leave_wfh_requests (
      id UUID PRIMARY KEY,
      request_code TEXT NOT NULL UNIQUE,
      employee_code TEXT NOT NULL,
      user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      employee_name TEXT NOT NULL,
      department TEXT,
      team_name TEXT,
      request_type TEXT NOT NULL CHECK (request_type IN ('Leave', 'WFH', 'Half-Day')),
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
      reviewed_by TEXT,
      review_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS leave_wfh_requests_emp_idx ON leave_wfh_requests (employee_code, created_at DESC);
    ALTER TABLE leave_wfh_requests DROP CONSTRAINT IF EXISTS leave_wfh_requests_request_type_check;
    ALTER TABLE leave_wfh_requests ADD CONSTRAINT leave_wfh_requests_request_type_check
      CHECK (request_type IN ('Leave', 'WFH', 'Half-Day'));
  `));

const getServerDateStr = (date = new Date()) =>
  date instanceof Date
    ? new Intl.DateTimeFormat('en-CA', {
      timeZone: ORG_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)
    : getOrgToday();

const getServerHHMM = (date = new Date()) =>
  date instanceof Date
    ? new Intl.DateTimeFormat('en-GB', {
      timeZone: ORG_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date)
    : getOrgNowTime();

const toDateOnly = (val) => formatPgDate(val);

export const verifyOfficeCheckIn = async (req, res) => {
  try {
    const workMode = req.body?.workMode === 'WFH' ? 'WFH' : 'Present';
    const geo = verifyOfficeGeofence(req.body?.lat, req.body?.lng, workMode);

    return res.status(200).json({
      success: true,
      workMode,
      location: {
        verified: geo.valid,
        distanceMeters: geo.distanceMeters,
        message: geo.reason,
      },
      ready: Boolean(geo.valid),
    });
  } catch (error) {
    console.error('Verify office check-in error:', error);
    return res.status(500).json({ success: false, message: 'Unable to verify office location.' });
  }
};

const resolveEmployeeContext = async (userId) => {
  const userRes = await pool.query(
    `SELECT u.id, u."fullName", u.email, u.role, e.employee_code, e.department, e.team_id, e.team_name
     FROM users u
     LEFT JOIN employees e ON e.user_id = u.id OR LOWER(e.email) = LOWER(u.email)
     WHERE u.id = $1
     LIMIT 1`,
    [userId],
  );
  const row = userRes.rows[0];
  if (!row) return null;
  return {
    userId: row.id,
    fullName: row.fullName,
    email: row.email,
    role: row.role,
    employeeCode: row.employee_code || `USR-${String(row.id).slice(0, 8).toUpperCase()}`,
    attendanceCode: row.role === 'team_lead'
      ? `TEAMLEAD-${String(row.id).replaceAll('-', '').slice(0, 12).toUpperCase()}`
      : row.employee_code || `USR-${String(row.id).slice(0, 8).toUpperCase()}`,
    department: row.department || 'Operations',
    teamId: row.team_id || '',
    teamName: row.team_name || '',
  };
};

const mapAttendanceRow = (row) => {
  const attendanceDate = toDateOnly(row.attendance_date);
  const weekday = new Date(`${attendanceDate}T00:00:00Z`).getUTCDay();
  const hasSelfie = Boolean(row.selfie_id);
  const expiresMs = row.selfie_expires_at ? new Date(row.selfie_expires_at).getTime() : 0;
  const isExpired = hasSelfie && expiresMs > 0 && expiresMs <= Date.now();
  const photoStatus = !hasSelfie ? 'none' : isExpired ? 'expired' : 'available';
  const photoNote = !hasSelfie
    ? 'No check-in photo captured.'
    : isExpired
      ? 'Check-in selfie automatically expired after 24 hours.'
      : 'Selfie retained for 24 hours from check-in.';

  const gpsZone =
    row.work_mode === 'WFH'
      ? `Remote WFH${row.gps_accuracy != null ? ` (±${Math.round(row.gps_accuracy)}m)` : ''}`
      : row.distance_meters != null
        ? `Office Geofence (${Math.round(row.distance_meters)}m)`
        : row.notes || 'Office Check-In';

  return {
    id: row.id,
    employeeId: row.employee_code,
    date: attendanceDate,
    workMode: row.work_mode,
    status: weekday === 0 ? 'Weekly Off' : weekday === 6 && row.status === 'Weekly Off' ? 'Not Checked In' : row.status,
    checkIn: row.check_in_time || null,
    checkOut: row.check_out_time || null,
    checkInAt: row.check_in_at ? new Date(row.check_in_at).toISOString() : null,
    checkOutAt: row.check_out_at ? new Date(row.check_out_at).toISOString() : null,
    gps:
      row.gps_lat != null && row.gps_lng != null
        ? {
          lat: row.gps_lat,
          lng: row.gps_lng,
          accuracy: row.gps_accuracy,
          distanceMeters: row.distance_meters,
          geofenceVerified: row.geofence_verified,
        }
        : null,
    gpsZone,
    networkVerified: row.network_verified,
    networkNote: row.network_note || '',
    photoVerified: photoStatus === 'available',
    photoStatus,
    photoNote,
    selfieId: row.selfie_id || null,
    selfieExpiresAt: row.selfie_expires_at ? new Date(row.selfie_expires_at).toISOString() : null,
    reportStatus: row.report_submitted ? 'Submitted' : 'Pending',
    workingHours:
      row.check_in_at && row.check_out_at
        ? Math.max(0, Math.round((new Date(row.check_out_at) - new Date(row.check_in_at)) / 36000) / 100)
        : null,
    notes: row.notes || '',
    source: 'backend',
  };
};

const mapLeaveRow = (row) => ({
  id: row.request_code,
  dbId: row.id,
  employeeId: row.employee_code,
  employeeName: row.employee_name,
  department: row.department || '',
  teamName: row.team_name || '',
  type: row.request_type,
  requestType: row.request_type,
  startDate: toDateOnly(row.start_date),
  endDate: toDateOnly(row.end_date),
  reason: row.reason,
  status: row.status,
  reviewedBy: row.reviewed_by || null,
  reviewNote: row.review_note || '',
  decisionReason: row.review_note || (row.status === 'Approved' ? `Approved by ${row.reviewed_by || 'reviewer'}.` : ''),
  createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  reviewedAt: row.status === 'Pending' ? null : (row.updated_at ? new Date(row.updated_at).toISOString() : null),
});

export const getMyAttendance = async (req, res) => {
  try {
    await initializeAttendanceTables();
    const ctx = await resolveEmployeeContext(req.user.id);
    if (!ctx) return res.status(404).json({ success: false, message: 'User not found.' });

    const serverDate = getServerDateStr();
    const recordsRes = await pool.query(
      `SELECT * FROM attendance_records
       WHERE (user_id = $1 AND account_role = $2)
          OR (user_id = $1 AND employee_code = $3)
       ORDER BY attendance_date DESC
       LIMIT 90`,
      [ctx.userId, ctx.role, ctx.employeeCode],
    );

    const leavesRes = await pool.query(
      `SELECT * FROM leave_wfh_requests
       WHERE employee_code = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [ctx.employeeCode],
    );

    const records = recordsRes.rows.map((row) => ({
      ...mapAttendanceRow(row),
      ...(ctx.role === 'team_lead' ? { employeeId: ctx.attendanceCode } : {}),
    }));
    const todayRecord = records.find((r) => r.date === serverDate) || null;

    return res.json({
      success: true,
      serverDate,
      employeeId: ctx.attendanceCode,
      todayRecord,
      records,
      leaveRequests: leavesRes.rows.map(mapLeaveRow),
    });
  } catch (error) {
    console.error('Get my attendance error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load attendance.' });
  }
};

export const checkIn = async (req, res) => {
  try {
    await initializeAttendanceTables();
    const ctx = await resolveEmployeeContext(req.user.id);
    if (!ctx) return res.status(404).json({ success: false, message: 'User not found.' });

    const now = new Date();
    const serverDate = getServerDateStr(now);
    if (new Date(`${serverDate}T00:00:00Z`).getUTCDay() === 0) {
      return res.status(403).json({ success: false, message: 'Sunday is the weekly off day. Check-in is unavailable.' });
    }
    const serverTime = getServerHHMM(now);
    const workMode = req.body?.workMode === 'WFH' ? 'WFH' : 'Present';
    const lat = parseCoordinate(req.body?.lat);
    const lng = parseCoordinate(req.body?.lng);
    const accuracy = req.body?.accuracy != null ? Number(req.body.accuracy) : null;
    const selfieDataUrl = req.body?.selfieDataUrl;

    const existingRes = await pool.query(
      `SELECT id, check_in_at FROM attendance_records
       WHERE user_id = $1 AND account_role = $2 AND attendance_date = $3 LIMIT 1`,
      [ctx.userId, ctx.role, serverDate],
    );
    if (existingRes.rows[0]?.check_in_at) {
      return res.status(409).json({
        success: false,
        message: 'Duplicate check-in prevented: you have already checked in today.',
      });
    }

    const geo = verifyOfficeGeofence(req.body?.lat, req.body?.lng, workMode);
    if (!geo.valid) {
      return res.status(403).json({ success: false, message: geo.reason });
    }

    const net = {
      verified: true,
      ip: String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '') || null,
      note: workMode === 'WFH' ? 'WFH location recorded.' : 'Office location verification active.',
    };

    const selfie = await saveTemporarySelfie({
      employeeCode: ctx.attendanceCode,
      userId: ctx.userId,
      attendanceDate: serverDate,
      dataUrl: selfieDataUrl,
    });

    const lateCutoff = process.env.OFFICE_LATE_CUTOFF || '09:30';
    const status =
      workMode === 'WFH' ? 'WFH' : serverTime > lateCutoff ? 'Late' : 'Present';

    const reportCheck = await pool.query(
      `SELECT 1 FROM daily_work_reports WHERE employee_code = $1 AND report_date = $2 LIMIT 1`,
      [ctx.employeeCode, serverDate],
    ).catch(() => ({ rowCount: 0 }));

    let insertRes;
    try {
      insertRes = await pool.query(
        `INSERT INTO attendance_records (
          id, employee_code, user_id, account_role, attendance_date, work_mode, status,
          check_in_at, check_in_time, gps_lat, gps_lng, gps_accuracy, distance_meters,
          geofence_verified, network_verified, network_ip, network_note,
          selfie_id, selfie_expires_at, report_submitted, notes
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12, $13,
          $14, $15, $16, $17,
          $18, $19, $20, $21
        )
        RETURNING *`,
        [
          crypto.randomUUID(),
          ctx.attendanceCode,
          ctx.userId,
          ctx.role,
          serverDate,
          workMode,
          status,
          now,
          serverTime,
          lat,
          lng,
          accuracy,
          geo.distanceMeters,
          geo.verified,
          net.verified,
          net.ip,
          net.note,
          selfie.selfieId,
          selfie.expiresAt,
          reportCheck.rowCount > 0,
          geo.reason,
        ],
      );
    } catch (pgError) {
      await deleteTemporarySelfie(selfie.selfieId);
      throw pgError;
    }

    await awardPerformancePoints({
      employeeCode: ctx.attendanceCode,
      userId: ctx.userId,
      category: 'attendance',
      eventKey: `attendance:${ctx.employeeCode}:${serverDate}`,
      description: `Marked attendance (${status}) on ${serverDate}`,
    }).catch(() => { });

    recordActivity(req, {
      module: 'Attendance',
      action: 'check_in',
      entityId: ctx.attendanceCode,
      description: `Checked in (${status}) at ${serverTime}.`,
    });

    const createdRecord = mapAttendanceRow(insertRes.rows[0]);
    emitDomainEvent({
      eventType: SOCKET_EVENTS.ATTENDANCE_CHECKED_IN,
      entityId: createdRecord.id,
      actorUserId: ctx.userId,
      rooms: [
        'org:management',
        'role:team_lead',
        `user:${ctx.userId}`,
        `employee:${ctx.employeeCode}`,
        ...(ctx.teamId ? [`team:${ctx.teamId}`] : []),
      ],
      scope: { employeeId: ctx.employeeCode, date: serverDate, teamId: ctx.teamId || null },
      summary: { employeeId: ctx.employeeCode, status: createdRecord.status, checkIn: createdRecord.checkIn },
    });
    emitDomainEvent({
      eventType: SOCKET_EVENTS.PERFORMANCE_UPDATED,
      entityId: ctx.employeeCode,
      actorUserId: ctx.userId,
      rooms: ['org:authenticated'],
      summary: { reason: 'attendance' },
    });

    return res.status(201).json({
      success: true,
      message: `Check-in recorded at ${serverTime} (${status}).`,
      record: createdRecord,
      selfieStorage: {
        expiresAt: selfie.expiresAt,
        cassandraTtlEnabled: selfie.storedInCassandra,
      },
    });
  } catch (error) {
    console.error('Check-in error:', error.message);
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message || 'Check-in failed.',
    });
  }
};

export const checkOut = async (req, res) => {
  try {
    await initializeAttendanceTables();
    const ctx = await resolveEmployeeContext(req.user.id);
    if (!ctx) return res.status(404).json({ success: false, message: 'User not found.' });

    const now = new Date();
    const serverDate = getServerDateStr(now);
    if (new Date(`${serverDate}T00:00:00Z`).getUTCDay() === 0) {
      return res.status(403).json({ success: false, message: 'Sunday is the weekly off day. Check-out is unavailable.' });
    }
    const serverTime = getServerHHMM(now);

    const existingRes = await pool.query(
      `SELECT * FROM attendance_records
       WHERE user_id = $1 AND account_role = $2 AND attendance_date = $3 LIMIT 1`,
      [ctx.userId, ctx.role, serverDate],
    );
    const record = existingRes.rows[0];

    if (!record || !record.check_in_at) {
      return res.status(400).json({
        success: false,
        message: 'You must check in before checking out.',
      });
    }

    if (record.check_out_at) {
      return res.status(409).json({
        success: false,
        message: 'Duplicate check-out prevented: you have already checked out today.',
      });
    }

    const reportRes = await pool.query(
      `SELECT 1 FROM daily_work_reports WHERE employee_code = $1 AND report_date = $2 LIMIT 1`,
      [ctx.employeeCode, serverDate],
    ).catch(() => ({ rowCount: 0 }));

    if (!record.report_submitted && reportRes.rowCount === 0) {
      return res.status(400).json({
        success: false,
        code: 'DAILY_REPORT_REQUIRED',
        message: 'Please submit your Daily Work Report before checking out.',
      });
    }

    const updatedRes = await pool.query(
      `UPDATE attendance_records
       SET check_out_at = $1,
           check_out_time = $2,
           report_submitted = TRUE,
           updated_at = NOW()
       WHERE id = $3 AND check_out_at IS NULL
       RETURNING *`,
      [now, serverTime, record.id],
    );
    if (!updatedRes.rowCount) {
      return res.status(409).json({
        success: false,
        message: 'Duplicate check-out prevented: you have already checked out today.',
      });
    }

    recordActivity(req, {
      module: 'Attendance',
      action: 'check_out',
      entityId: ctx.attendanceCode,
      description: `Checked out at ${serverTime}.`,
    });

    const updatedRecord = mapAttendanceRow(updatedRes.rows[0]);
    emitDomainEvent({
      eventType: SOCKET_EVENTS.ATTENDANCE_CHECKED_OUT,
      entityId: updatedRecord.id,
      actorUserId: ctx.userId,
      rooms: [
        'org:management',
        'role:team_lead',
        `user:${ctx.userId}`,
        `employee:${ctx.employeeCode}`,
        ...(ctx.teamId ? [`team:${ctx.teamId}`] : []),
      ],
      scope: { employeeId: ctx.employeeCode, date: serverDate, teamId: ctx.teamId || null },
      summary: { employeeId: ctx.employeeCode, checkOut: updatedRecord.checkOut },
    });

    return res.json({
      success: true,
      message: `Checked out at ${serverTime}.`,
      record: updatedRecord,
    });
  } catch (error) {
    console.error('Check-out error:', error);
    return res.status(500).json({ success: false, message: 'Check-out failed.' });
  }
};

export const getAttendanceSelfie = async (req, res) => {
  try {
    await initializeAttendanceTables();
    const selfieId = String(req.params.selfieId || '').trim();
    if (!selfieId) {
      return res.status(400).json({ success: false, message: 'Selfie ID is required.' });
    }

    const recRes = await pool.query(
      `SELECT a.employee_code, a.user_id, a.selfie_expires_at,
              e.reporting_manager_id, e.team_id, e.role AS emp_role
       FROM attendance_records a
       LEFT JOIN employees e ON e.employee_code = a.employee_code
       WHERE a.selfie_id = $1
       LIMIT 1`,
      [selfieId],
    );

    if (recRes.rowCount === 0) {
      return res.status(404).json({ success: false, expired: true, message: 'Attendance selfie not found.' });
    }

    const target = recRes.rows[0];
    const role = req.user?.role;

    if (role === 'employee') {
      const ctx = await resolveEmployeeContext(req.user.id);
      if (target.user_id !== req.user.id && target.employee_code !== ctx?.employeeCode) {
        return res.status(403).json({ success: false, message: 'You can only view your own attendance photos.' });
      }
    } else if (role === 'team_lead') {
      const leadRes = await pool.query(
        `SELECT employee_code, team_id FROM employees WHERE user_id = $1 LIMIT 1`,
        [req.user.id],
      );
      const lead = leadRes.rows[0];
      const isSelf = target.user_id === req.user.id || target.employee_code === lead?.employee_code;
      const isReport =
        lead &&
        (target.reporting_manager_id === lead.employee_code ||
          (lead.team_id && target.team_id === lead.team_id));
      if (!isSelf && !isReport) {
        return res.status(403).json({ success: false, message: 'Team leads can only view selfies for their team members.' });
      }
    } else if (role === 'admin') {
      if (target.emp_role === 'Super Admin') {
        return res.status(403).json({ success: false, message: 'Access denied for Super Admin attendance photo.' });
      }
    } else if (role !== 'super_admin') {
      return res.status(403).json({ success: false, message: 'Not authorized to view attendance photos.' });
    }

    const selfie = await getTemporarySelfie(selfieId);
    if (selfie.expired || !selfie.buffer) {
      return res.status(410).json({
        success: false,
        expired: true,
        message: 'Check-in selfie has expired after 24 hours.',
      });
    }

    return res.json({
      success: true,
      selfieId,
      mimeType: selfie.mimeType,
      expiresAt: selfie.expiresAt,
      dataUrl: `data:${selfie.mimeType};base64,${selfie.buffer.toString('base64')}`,
    });
  } catch (error) {
    console.error('Get attendance selfie error:', error.message);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to load attendance selfie.',
    });
  }
};

export const listAuthorizedAttendance = async (req, res) => {
  const role = req.user?.role;
  if (!['super_admin', 'admin', 'team_lead'].includes(role)) {
    return res.status(403).json({
      success: false,
      message: 'Only Team Leads, Admins, and Super Admins can view organization attendance.',
    });
  }

  try {
    await initializeAttendanceTables();
    const { date, employeeId } = req.query;
    const conditions = [];
    const params = [];

    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      return res.status(400).json({ success: false, message: 'Date must use YYYY-MM-DD format.' });
    }
    if (date) {
      params.push(String(date));
      conditions.push(`a.attendance_date = $${params.length}`);
    }
    if (employeeId) {
      params.push(String(employeeId).trim());
      conditions.push(`a.employee_code = $${params.length}`);
    }

    if (role === 'admin') {
      conditions.push(`COALESCE(e.role, 'Employee') <> 'Super Admin'`);
    } else if (role === 'team_lead') {
      params.push(req.user.id);
      conditions.push(`(e.reporting_manager_id = (SELECT employee_code FROM employees WHERE user_id = $${params.length} LIMIT 1)
        OR e.team_id IN (SELECT t.id::text FROM teams t WHERE t."teamLeadId" = $${params.length})
        OR e.team_id IN (SELECT lead.team_id FROM employees lead WHERE lead.user_id = $${params.length} AND lead.team_id IS NOT NULL))`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const recordsRes = await pool.query(
      `SELECT a.*, e.full_name, e.department, e.team_name, e.role AS emp_role
       FROM attendance_records a
       LEFT JOIN employees e ON e.employee_code = a.employee_code
       ${whereClause}
       ORDER BY a.attendance_date DESC, a.check_in_at DESC NULLS LAST
       LIMIT 5000`,
      params,
    );

    const leaveWhere = role === 'team_lead'
      ? `WHERE (e.reporting_manager_id = (SELECT employee_code FROM employees WHERE user_id = $1 LIMIT 1)
          OR e.team_id IN (SELECT t.id::text FROM teams t WHERE t."teamLeadId" = $1)
          OR e.team_id IN (SELECT lead.team_id FROM employees lead WHERE lead.user_id = $1 AND lead.team_id IS NOT NULL))`
      : role === 'admin'
        ? `WHERE COALESCE(e.role, 'Employee') <> 'Super Admin'`
        : '';

    const leavesRes = await pool.query(
      `SELECT l.* FROM leave_wfh_requests l
       LEFT JOIN employees e ON e.employee_code = l.employee_code
       ${leaveWhere}
       ORDER BY l.created_at DESC
       LIMIT 1000`,
      role === 'team_lead' ? [req.user.id] : [],
    );

    return res.json({
      success: true,
      serverDate: getServerDateStr(),
      records: recordsRes.rows.map((row) => ({
        ...mapAttendanceRow(row),
        employeeName: row.full_name || row.employee_code,
        department: row.department || '',
        teamName: row.team_name || '',
      })),
      leaveRequests: leavesRes.rows.map(mapLeaveRow),
    });
  } catch (error) {
    console.error('List authorized attendance error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load attendance records.' });
  }
};

export const createLeaveRequest = async (req, res) => {
  try {
    await initializeAttendanceTables();
    const ctx = await resolveEmployeeContext(req.user.id);
    if (!ctx) return res.status(404).json({ success: false, message: 'User not found.' });

    const type = req.body?.requestType || req.body?.type || 'Leave';
    if (!['Leave', 'WFH', 'Half-Day'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Request type must be Leave, WFH, or Half-Day.' });
    }
    const startDate = String(req.body?.startDate || '').trim();
    const endDate = String(req.body?.endDate || startDate).trim();
    const reason = String(req.body?.reason || '').trim();

    if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
      return res.status(400).json({
        success: false,
        message: 'The selected leave date is invalid.',
      });
    }
    if (isPastDateInOrg(startDate)) {
      return res.status(400).json({
        success: false,
        message: 'Start date cannot be in the past for a new request.',
      });
    }
    if (endDate < startDate) {
      return res.status(400).json({
        success: false,
        message: 'End date cannot be earlier than start date.',
      });
    }
    if (!reason || reason.length > 2000 ||
      Math.ceil((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000) > 365) {
      return res.status(400).json({
        success: false,
        message: 'A valid reason (max 2000 characters) and date range (<= 365 days) are required.',
      });
    }

    const overlap = await pool.query(
      `SELECT 1 FROM leave_wfh_requests WHERE employee_code = $1 AND status <> 'Rejected'
       AND start_date <= $3 AND end_date >= $2 LIMIT 1`,
      [ctx.employeeCode, startDate, endDate],
    );
    if (overlap.rowCount) {
      return res.status(409).json({ success: false, message: 'An active leave/WFH request already overlaps those dates.' });
    }

    const requestCode = `LR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const result = await pool.query(
      `INSERT INTO leave_wfh_requests (
        id, request_code, employee_code, user_id, employee_name, department, team_name,
        request_type, start_date, end_date, reason, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Pending')
      RETURNING *`,
      [
        crypto.randomUUID(),
        requestCode,
        ctx.employeeCode,
        ctx.userId,
        ctx.fullName,
        ctx.department,
        ctx.teamName,
        type,
        startDate,
        endDate,
        reason,
      ],
    );

    const createdLeave = mapLeaveRow(result.rows[0]);

    notifyAdmins(
      {
        type: 'leave_requested',
        title: `New ${type} request: ${createdLeave.id}`,
        body: `${ctx.fullName} requested ${type} (${startDate} to ${endDate}).`,
        module: 'Attendance & Leave',
        entityId: createdLeave.id,
        targetRoute: 'attendance',
        dedupeKey: `leave:${createdLeave.id}:created`,
      },
      ctx.userId,
    );
    const mgrRes = await pool.query(
      'SELECT reporting_manager_id FROM employees WHERE employee_code = $1 LIMIT 1',
      [ctx.employeeCode],
    );
    const managerCode = mgrRes.rows[0]?.reporting_manager_id;
    if (managerCode && managerCode !== ctx.employeeCode) {
      notifyEmployeeCode(managerCode, {
        type: 'leave_requested',
        title: `New ${type} request: ${createdLeave.id}`,
        body: `${ctx.fullName} requested ${type} (${startDate} to ${endDate}).`,
        module: 'Attendance & Leave',
        entityId: createdLeave.id,
        targetRoute: 'attendance',
        excludeUserId: ctx.userId,
        dedupeKey: `leave:${createdLeave.id}:manager:${managerCode}`,
      });
    }

    emitDomainEvent({
      eventType: SOCKET_EVENTS.LEAVE_REQUESTED,
      entityId: createdLeave.id,
      actorUserId: ctx.userId,
      rooms: [
        'org:management',
        'role:team_lead',
        `user:${ctx.userId}`,
        `employee:${ctx.employeeCode}`,
        ...(ctx.teamId ? [`team:${ctx.teamId}`] : []),
      ],
      scope: { employeeId: ctx.employeeCode, teamId: ctx.teamId || null },
      summary: { id: createdLeave.id, type: createdLeave.type, status: createdLeave.status },
    });

    return res.status(201).json({
      success: true,
      message: `${type} request submitted.`,
      request: createdLeave,
    });
  } catch (error) {
    console.error('Create leave request error:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit request.' });
  }
};

export const updateLeaveRequestStatus = async (req, res) => {
  if (!['super_admin', 'admin', 'team_lead'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Not authorized to review requests.' });
  }

  try {
    await initializeAttendanceTables();
    const lookup = String(req.params.id || '').trim();
    const status = req.body?.status;
    const reviewNote = String(req.body?.reviewNote || '').trim();

    if (!['Approved', 'Rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Status must be Approved or Rejected.' });
    }

    const client = await pool.connect();
    let result;
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        `SELECT l.*, e.reporting_manager_id, e.team_id FROM leave_wfh_requests l
         LEFT JOIN employees e ON e.employee_code = l.employee_code
         WHERE l.request_code = $1 OR l.id::text = $1 FOR UPDATE OF l`, [lookup]);
      const existing = existingRes.rows[0];
      if (!existing) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Request not found.' });
      }
      if (existing.status !== 'Pending') {
        await client.query('ROLLBACK');
        return res.status(409).json({ success: false, message: 'This request has already been reviewed.' });
      }
      if (existing.user_id === req.user.id) {
        await client.query('ROLLBACK');
        return res.status(403).json({ success: false, message: 'You cannot approve or reject your own leave/WFH request.' });
      }
      if (req.user.role === 'team_lead') {
        const scopeRes = await client.query(
          `SELECT 1 FROM employees e WHERE e.employee_code = $1 AND (
            e.reporting_manager_id = (SELECT employee_code FROM employees WHERE user_id = $2 LIMIT 1)
            OR e.team_id IN (SELECT t.id::text FROM teams t WHERE t."teamLeadId" = $2)
            OR e.team_id IN (SELECT lead.team_id FROM employees lead WHERE lead.user_id = $2 AND lead.team_id IS NOT NULL)) LIMIT 1`,
          [existing.employee_code, req.user.id]);
        if (!scopeRes.rowCount) {
          await client.query('ROLLBACK');
          return res.status(403).json({ success: false, message: 'You may review requests only for employees in your team.' });
        }
      }
      result = await client.query(
        `UPDATE leave_wfh_requests
       SET status = $1,
           review_note = $2,
           reviewed_by = $3,
           updated_at = NOW()
       WHERE request_code = $4 OR id::text = $4
       RETURNING *`,
        [status, reviewNote, req.user.fullName || req.user.username || 'Reviewer', lookup]);
      if (status === 'Approved') {
        const dates = enumerateDateRange(toDateOnly(existing.start_date), toDateOnly(existing.end_date));
        for (const date of dates) {
          await client.query(
            `INSERT INTO attendance_records (id, employee_code, user_id, attendance_date, work_mode, status, notes)
             VALUES ($1, $2, $3, $4, $5, $5, $6)
             ON CONFLICT (employee_code, attendance_date) DO UPDATE SET
               work_mode = EXCLUDED.work_mode, status = EXCLUDED.status, notes = EXCLUDED.notes, updated_at = NOW()
             WHERE attendance_records.check_in_at IS NULL
               AND attendance_records.status NOT IN ('Present', 'Late', 'Half-Day', 'Absent')`,
            [crypto.randomUUID(), existing.employee_code, existing.user_id, date, existing.request_type,
            `Approved ${existing.request_type} request ${existing.request_code}.`],
          );
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => { });
      throw error;
    } finally {
      client.release();
    }

    const updatedLeave = mapLeaveRow(result.rows[0]);
    notifyEmployeeCode(existing.employee_code, {
      type: status === 'Approved' ? 'leave_approved' : 'leave_rejected',
      title: `${existing.request_type} request ${status.toLowerCase()}`,
      body: reviewNote || `Your ${existing.request_type} request (${toDateOnly(existing.start_date)} to ${toDateOnly(existing.end_date)}) was ${status.toLowerCase()}.`,
      module: 'Attendance & Leave', entityId: updatedLeave.id, targetRoute: 'attendance',
      excludeUserId: req.user.id, dedupeKey: `leave:${updatedLeave.id}:${status.toLowerCase()}`,
    });
    emitDomainEvent({
      eventType: status === 'Approved' ? SOCKET_EVENTS.LEAVE_APPROVED : SOCKET_EVENTS.LEAVE_REJECTED,
      entityId: updatedLeave.id,
      actorUserId: req.user?.id,
      rooms: [
        'org:management',
        'role:team_lead',
        `employee:${updatedLeave.employeeId}`,
      ],
      scope: { employeeId: updatedLeave.employeeId },
      summary: { id: updatedLeave.id, status: updatedLeave.status },
    });

    return res.json({
      success: true,
      request: updatedLeave,
    });
  } catch (error) {
    console.error('Update leave request error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update request.' });
  }
};

export const exportAttendanceReport = async (req, res) => {
  if (!['super_admin', 'admin', 'team_lead'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Not authorized to export attendance.' });
  }
  try {
    await initializeAttendanceTables();
    const { startDate, endDate, department, teamId, employeeId, format } = req.query;
    if (!isValidDateString(String(startDate || '')) || !isValidDateString(String(endDate || '')) || endDate < startDate || !['xlsx', 'pdf'].includes(format)) {
      return res.status(400).json({ success: false, message: 'A valid date range and xlsx or pdf format are required.' });
    }
    const params = [startDate, endDate];
    const filters = ['a.attendance_date BETWEEN $1 AND $2'];
    const add = (clause, value) => { params.push(value); filters.push(clause.replace('?', `$${params.length}`)); };
    if (department && department !== 'all') add('e.department = ?', department);
    if (teamId && teamId !== 'all') add('e.team_id = ?', teamId);
    if (employeeId && employeeId !== 'all') add('a.employee_code = ?', employeeId);
    if (req.user.role === 'team_lead') {
      params.push(req.user.id);
      filters.push(`(e.reporting_manager_id = (SELECT employee_code FROM employees WHERE user_id = $${params.length} LIMIT 1)
        OR e.team_id IN (SELECT id::text FROM teams WHERE "teamLeadId" = $${params.length})
        OR e.team_id = (SELECT team_id FROM employees WHERE user_id = $${params.length} LIMIT 1))`);
    } else if (req.user.role === 'admin') filters.push(`COALESCE(e.role, 'Employee') <> 'Super Admin'`);
    const result = await pool.query(
      `SELECT a.*, e.full_name, e.department, e.team_name FROM attendance_records a
       LEFT JOIN employees e ON e.employee_code = a.employee_code WHERE ${filters.join(' AND ')}
       ORDER BY a.attendance_date, e.full_name`, params);
    const rows = result.rows.map((r) => ({
      Employee: r.full_name || r.employee_code, Code: r.employee_code, Department: r.department || '',
      Team: r.team_name || '', Date: toDateOnly(r.attendance_date), Status: r.status,
      'Work Mode': r.work_mode || '', 'Check-in': r.check_in_time || '', 'Check-out': r.check_out_time || '',
      'Working Hours': r.check_in_at && r.check_out_at ? ((new Date(r.check_out_at) - new Date(r.check_in_at)) / 3600000).toFixed(2) : '',
      'Daily Report': r.report_submitted ? 'Submitted' : 'Pending',
      'Geofence Verified': r.geofence_verified ? 'Yes' : 'No',
      'Network Verified': r.network_verified ? 'Yes' : 'No',
    }));
    const filename = `attendance-${startDate}-to-${endDate}.${format}`;
    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Attendance');
      sheet.columns = Object.keys(rows[0] || { Employee: '', Code: '', Department: '', Team: '', Date: '', Status: '', 'Work Mode': '', 'Check-in': '', 'Check-out': '', 'Working Hours': '', 'Daily Report': '', 'Geofence Verified': '', 'Network Verified': '' }).map((header) => ({ header, key: header, width: Math.max(14, header.length + 3) }));
      rows.forEach((row) => sheet.addRow(row));
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF292929' } };
      sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      const workbookBuffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.end(Buffer.from(workbookBuffer));
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    const doc = new PDFDocument({ margin: 30, size: 'A4', layout: 'landscape' });
    doc.pipe(res);
    doc.fontSize(16).text('Attendance Report', { align: 'center' }).moveDown(0.5);
    doc.fontSize(9).text(`Period: ${startDate} to ${endDate} | Records: ${rows.length}`).moveDown();
    const pdfHeaders = ['Date', 'Employee / ID', 'Team / Dept', 'Status / Mode', 'In', 'Out', 'Hours', 'Report'];
    const pdfWidths = [58, 120, 145, 90, 45, 45, 45, 65];
    const drawPdfHeader = () => {
      const y = doc.y;
      doc.rect(doc.page.margins.left, y - 2, pdfWidths.reduce((a, b) => a + b, 0), 18).fill('#292929');
      doc.fillColor('#ffffff').fontSize(8);
      let x = doc.page.margins.left;
      pdfHeaders.forEach((header, index) => { doc.text(header, x + 3, y + 3, { width: pdfWidths[index] - 6, lineBreak: false }); x += pdfWidths[index]; });
      doc.y = y + 22;
      doc.fillColor('#292929');
    };
    drawPdfHeader();
    rows.forEach((row) => {
      if (doc.y > doc.page.height - doc.page.margins.bottom - 28) { doc.addPage(); drawPdfHeader(); }
      const values = [row.Date, `${row.Employee} (${row.Code})`, `${row.Team} / ${row.Department}`, `${row.Status} / ${row['Work Mode']}`, row['Check-in'], row['Check-out'], row['Working Hours'], row['Daily Report']];
      let x = doc.page.margins.left;
      const y = doc.y;
      values.forEach((value, index) => { doc.fontSize(7).text(value || '—', x + 3, y, { width: pdfWidths[index] - 6, height: 20, ellipsis: true }); x += pdfWidths[index]; });
      doc.y = y + 22;
      doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.margins.left + pdfWidths.reduce((a, b) => a + b, 0), doc.y).strokeColor('#e4e1e0').stroke();
      doc.y += 3;
    });
    doc.end();
  } catch (error) {
    console.error('Export attendance error:', error);
    if (!res.headersSent) return res.status(500).json({ success: false, message: 'Failed to export attendance report.' });
  }
};

const ALLOWED_CORRECTION_STATUSES = new Set([
  'Present',
  'Late',
  'Absent',
  'Leave',
  'Half-Day',
  'WFH',
  'Holiday',
  'Weekly Off',
]);

export const correctAttendanceRecord = async (req, res) => {
  if (!['super_admin', 'admin'].includes(req.user?.role)) {
    return res.status(403).json({
      success: false,
      message: 'Only Super Admin or Admin can perform historical attendance corrections.',
    });
  }

  try {
    await initializeAttendanceTables();
    await ensureAttendancePolicyTables();

    const employeeCode = String(req.body?.employeeId || req.body?.employeeCode || '').trim();
    const date = String(req.body?.date || '').trim();
    const correctedStatus = String(req.body?.correctedStatus || '').trim();
    const reason = String(req.body?.reason || '').trim();

    if (!employeeCode) {
      return res.status(400).json({ success: false, message: 'Employee ID is required.' });
    }
    if (!isValidDateString(date)) {
      return res.status(400).json({ success: false, message: 'The selected date is invalid.' });
    }
    if (date > getOrgToday()) {
      return res.status(400).json({ success: false, message: 'Future dates cannot be corrected.' });
    }
    if (!ALLOWED_CORRECTION_STATUSES.has(correctedStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid corrected attendance status.' });
    }
    if (reason.length < 5 || reason.length > 1000) {
      return res.status(400).json({
        success: false,
        message: 'A clear correction reason (at least 5 characters) is required.',
      });
    }

    const empRes = await pool.query(
      'SELECT employee_code, user_id, team_id, role FROM employees WHERE employee_code = $1 LIMIT 1',
      [employeeCode],
    );
    if (!empRes.rowCount) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }
    if (req.user.role === 'admin' && empRes.rows[0].role === 'Super Admin') {
      return res.status(403).json({
        success: false,
        message: 'Admin cannot modify Super Admin attendance records.',
      });
    }

    const existingRes = await pool.query(
      'SELECT * FROM attendance_records WHERE employee_code = $1 AND attendance_date = $2::date LIMIT 1',
      [employeeCode, date],
    );
    const previousStatus = existingRes.rowCount ? existingRes.rows[0].status : 'Not Checked In';
    const workMode = correctedStatus === 'WFH' ? 'WFH' : correctedStatus === 'Leave' ? 'Leave' : 'Office';

    const db = await pool.connect();
    let savedRow;
    try {
      await db.query('BEGIN');
      const upsertRes = await db.query(
        `INSERT INTO attendance_records (id, employee_code, user_id, attendance_date, work_mode, status, notes)
         VALUES ($1, $2, $3, $4::date, $5, $6, $7)
         ON CONFLICT (employee_code, attendance_date) DO UPDATE SET
           work_mode = EXCLUDED.work_mode,
           status = EXCLUDED.status,
           notes = COALESCE(NULLIF(attendance_records.notes, ''), '') || $8,
           updated_at = NOW()
         RETURNING *`,
        [
          crypto.randomUUID(),
          employeeCode,
          empRes.rows[0].user_id,
          date,
          workMode,
          correctedStatus,
          `Corrected to ${correctedStatus}: ${reason}`,
          `\n[Corrected ${previousStatus} -> ${correctedStatus}]: ${reason}`,
        ],
      );
      savedRow = upsertRes.rows[0];

      await db.query(
        `INSERT INTO attendance_corrections (
          id, employee_code, attendance_date, previous_status, corrected_status, reason, corrected_by, corrected_by_name
        ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)`,
        [
          crypto.randomUUID(),
          employeeCode,
          date,
          previousStatus,
          correctedStatus,
          reason,
          req.user.id,
          req.user.name || req.user.email || 'Admin',
        ],
      );
      await db.query('COMMIT');
    } catch (err) {
      await db.query('ROLLBACK').catch(() => { });
      throw err;
    } finally {
      db.release();
    }

    recordActivity(req, {
      module: 'Attendance & Leave',
      action: 'attendance_corrected',
      entityId: savedRow.id,
      description: `Corrected attendance for ${employeeCode} on ${date} from ${previousStatus} to ${correctedStatus}.`,
      oldValue: { status: previousStatus, date },
      newValue: { status: correctedStatus, date, reason },
    });

    emitDomainEvent({
      eventType: SOCKET_EVENTS.ATTENDANCE_CORRECTED,
      entityId: savedRow.id,
      actorUserId: req.user.id,
      rooms: [
        'org:management',
        'role:team_lead',
        `employee:${employeeCode}`,
        ...(empRes.rows[0].team_id ? [`team:${empRes.rows[0].team_id}`] : []),
      ],
      scope: { employeeId: employeeCode, date },
      summary: { employeeId: employeeCode, date, previousStatus, correctedStatus },
    });

    return res.json({
      success: true,
      message: 'Attendance record corrected.',
      record: {
        id: savedRow.id,
        employeeId: savedRow.employee_code,
        date: toDateOnly(savedRow.attendance_date),
        status: savedRow.status,
        previousStatus,
        reason,
      },
    });
  } catch (error) {
    console.error('Correct attendance error:', error);
    return res.status(500).json({ success: false, message: 'Failed to correct attendance record.' });
  }
};

export const listHolidays = async (req, res) => {
  try {
    await ensureAttendancePolicyTables();
    const result = await pool.query('SELECT * FROM organization_holidays ORDER BY holiday_date ASC');
    return res.json({
      success: true,
      holidays: result.rows.map((r) => ({
        id: r.id,
        date: toDateOnly(r.holiday_date),
        name: r.name,
        description: r.description,
      })),
    });
  } catch (error) {
    console.error('List holidays error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load holidays.' });
  }
};

export const createHoliday = async (req, res) => {
  if (!['super_admin', 'admin'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can configure holidays.' });
  }
  try {
    await ensureAttendancePolicyTables();
    const date = String(req.body?.date || '').trim();
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!isValidDateString(date) || !name) {
      return res.status(400).json({ success: false, message: 'Valid holiday date and name are required.' });
    }
    const id = `HOL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const result = await pool.query(
      `INSERT INTO organization_holidays (id, holiday_date, name, description, created_by)
       VALUES ($1, $2::date, $3, $4, $5)
       ON CONFLICT (holiday_date) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
       RETURNING *`,
      [id, date, name, description, req.user.id],
    );
    return res.status(201).json({
      success: true,
      holiday: {
        id: result.rows[0].id,
        date: toDateOnly(result.rows[0].holiday_date),
        name: result.rows[0].name,
        description: result.rows[0].description,
      },
    });
  } catch (error) {
    console.error('Create holiday error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save holiday.' });
  }
};

export const deleteHoliday = async (req, res) => {
  if (!['super_admin', 'admin'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Only Super Admin or Admin can remove holidays.' });
  }
  try {
    await ensureAttendancePolicyTables();
    const result = await pool.query('DELETE FROM organization_holidays WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Holiday not found.' });
    return res.json({ success: true, message: 'Holiday removed.' });
  } catch (error) {
    console.error('Delete holiday error:', error);
    return res.status(500).json({ success: false, message: 'Failed to remove holiday.' });
  }
};

export const reconcileAbsences = async (req, res) => {
  if (!['super_admin', 'admin'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Not authorized to run absence reconciliation.' });
  }
  try {
    const targetDates = Array.isArray(req.body?.dates) ? req.body.dates : null;
    const summary = await runAbsenceReconciliation({ lookbackDays: 7, targetDates });
    return res.json({ success: true, ...summary });
  } catch (error) {
    console.error('Reconcile absences error:', error);
    return res.status(500).json({ success: false, message: 'Failed to reconcile absences.' });
  }
};
