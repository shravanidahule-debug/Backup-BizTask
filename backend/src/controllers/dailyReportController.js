import crypto from 'node:crypto';
import pool from '../config/postgres.js';
import { recordActivity } from '../services/activityLogService.js';
import { awardPerformancePoints } from '../services/performanceService.js';
import { emitDomainEvent, SOCKET_EVENTS } from '../services/socketService.js';

let initialized;

export const initializeDailyReportsTable = () =>
  (initialized ||= pool.query(`
    CREATE TABLE IF NOT EXISTS daily_work_reports (
      id UUID PRIMARY KEY,
      report_id TEXT NOT NULL UNIQUE,
      employee_code TEXT NOT NULL,
      user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      employee_name TEXT NOT NULL,
      department TEXT,
      team_name TEXT,
      report_date DATE NOT NULL,
      completed_tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
      completed_activities JSONB NOT NULL DEFAULT '[]'::jsonb,
      work_in_progress TEXT,
      progress_updates TEXT,
      challenges TEXT,
      additional_notes TEXT,
      attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'Submitted',
      submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (employee_code, report_date)
    );
    CREATE INDEX IF NOT EXISTS daily_work_reports_date_idx ON daily_work_reports (report_date DESC);
  `));

const toDateOnly = (val) => {
  if (!(val instanceof Date)) return String(val || '').slice(0, 10);
  const y = val.getFullYear();
  const m = String(val.getMonth() + 1).padStart(2, '0');
  const d = String(val.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const mapReportRow = (row) => {
  const submittedAt = row.submitted_at ? new Date(row.submitted_at).toISOString() : null;
  return {
  id: row.report_id,
  dbId: row.id,
  employeeId: row.employee_code,
  employeeName: row.employee_name,
  department: row.department || '',
  teamName: row.team_name || '',
  // report_date is written as the submission's India-local calendar date. Keep
  // it canonical so older rows and timestamps near UTC midnight filter alike.
  reportDate: toDateOnly(row.report_date),
  completedTasks: Array.isArray(row.completed_tasks) ? row.completed_tasks : [],
  completedActivities: Array.isArray(row.completed_activities) ? row.completed_activities : [],
  workInProgress: row.work_in_progress || '',
  progressUpdates: row.progress_updates || '',
  challenges: row.challenges || '',
  additionalNotes: row.additional_notes || '',
  attachments: Array.isArray(row.attachments) ? row.attachments : [],
  status: row.status || 'Submitted',
  submittedAt,
  };
};

const resolveEmployeeContext = async (userId) => {
  const res = await pool.query(
    `SELECT u.id, u."fullName", u.email, e.employee_code, e.department, e.team_name
     FROM users u
     LEFT JOIN employees e ON e.user_id = u.id OR LOWER(e.email) = LOWER(u.email)
     WHERE u.id = $1 LIMIT 1`,
    [userId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    userId: row.id,
    fullName: row.fullName,
    employeeCode: row.employee_code || `USR-${String(row.id).slice(0, 8).toUpperCase()}`,
    department: row.department || 'Operations',
    teamName: row.team_name || '',
  };
};

export const getMyDailyReports = async (req, res) => {
  try {
    await initializeDailyReportsTable();
    const ctx = await resolveEmployeeContext(req.user.id);
    if (!ctx) return res.status(404).json({ success: false, message: 'User not found.' });

    const result = await pool.query(
      `SELECT * FROM daily_work_reports WHERE employee_code = $1 ORDER BY report_date DESC LIMIT 60`,
      [ctx.employeeCode],
    );

    return res.json({
      success: true,
      reports: result.rows.map(mapReportRow),
    });
  } catch (error) {
    console.error('Get my daily reports error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load daily work reports.' });
  }
};

export const submitDailyReport = async (req, res) => {
  try {
    await initializeDailyReportsTable();
    const ctx = await resolveEmployeeContext(req.user.id);
    if (!ctx) return res.status(404).json({ success: false, message: 'User not found.' });

    const {
      completedTasks = [],
      completedActivities = [],
      workInProgress = '',
      progressUpdates = '',
      challenges = '',
      additionalNotes = '',
      attachments = [],
    } = req.body || {};

    const hasContent =
      (Array.isArray(completedTasks) && completedTasks.length > 0) ||
      (Array.isArray(completedActivities) && completedActivities.length > 0) ||
      String(workInProgress).trim() ||
      String(progressUpdates).trim();

    if (!hasContent) {
      return res.status(400).json({
        success: false,
        message: 'Include at least one completed task/activity or progress summary before submitting.',
      });
    }

    const insertRes = await pool.query(
      `WITH submission AS (SELECT clock_timestamp() AS submitted_at)
      INSERT INTO daily_work_reports (
        id, report_id, employee_code, user_id, employee_name, department, team_name,
        report_date, completed_tasks, completed_activities, work_in_progress,
        progress_updates, challenges, additional_notes, attachments, status, submitted_at
      )
      SELECT $1,
        'DWR-' || TO_CHAR((submission.submitted_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYYMMDD') || '-' || $2,
        $2, $3, $4, $5, $6,
        (submission.submitted_at AT TIME ZONE 'Asia/Kolkata')::date,
        $7::jsonb, $8::jsonb, $9, $10, $11, $12, $13::jsonb, 'Submitted', submission.submitted_at
      FROM submission
      RETURNING *`,
      [
        crypto.randomUUID(),
        ctx.employeeCode,
        ctx.userId,
        ctx.fullName,
        ctx.department,
        ctx.teamName,
        JSON.stringify(Array.isArray(completedTasks) ? completedTasks : []),
        JSON.stringify(Array.isArray(completedActivities) ? completedActivities : []),
        String(workInProgress || '').trim(),
        String(progressUpdates || '').trim(),
        String(challenges || '').trim(),
        String(additionalNotes || '').trim(),
        JSON.stringify(Array.isArray(attachments) ? attachments : []),
      ],
    );

    const report = mapReportRow(insertRes.rows[0]);

    // Unlock attendance check-out for the server-recorded India submission date.
    await pool.query(
      `UPDATE attendance_records
       SET report_submitted = TRUE, updated_at = NOW()
      WHERE (employee_code = $1 OR user_id = $2) AND attendance_date = $3`,
      [ctx.employeeCode, ctx.userId, report.reportDate],
    ).catch(() => {});

    await awardPerformancePoints({
      employeeCode: ctx.employeeCode,
      userId: ctx.userId,
      category: 'daily_report',
      eventKey: `daily_report:${ctx.employeeCode}:${report.reportDate}`,
      description: `Submitted Daily Work Report for ${report.reportDate}`,
    }).catch(() => {});

    recordActivity(req, {
      module: 'Daily Work Reports',
      action: 'submit_daily_report',
      entityId: report.id,
      description: `Submitted Daily Work Report for ${report.reportDate}.`,
    });

    emitDomainEvent({
      eventType: SOCKET_EVENTS.REPORT_SUBMITTED,
      entityId: report.id,
      actorUserId: ctx.userId,
      rooms: ['org:management', 'role:team_lead', `user:${ctx.userId}`, `employee:${ctx.employeeCode}`],
      scope: { employeeId: ctx.employeeCode, date: report.reportDate },
      summary: { id: report.id, reportDate: report.reportDate },
    });
    emitDomainEvent({
      eventType: SOCKET_EVENTS.ATTENDANCE_UPDATED,
      entityId: ctx.employeeCode,
      actorUserId: ctx.userId,
      rooms: ['org:management', 'role:team_lead', `user:${ctx.userId}`, `employee:${ctx.employeeCode}`],
      scope: { employeeId: ctx.employeeCode, date: report.reportDate },
      summary: { reportStatus: 'Submitted' },
    });
    emitDomainEvent({
      eventType: SOCKET_EVENTS.PERFORMANCE_UPDATED,
      entityId: ctx.employeeCode,
      actorUserId: ctx.userId,
      rooms: ['org:authenticated'],
      summary: { reason: 'daily_report' },
    });

    return res.status(201).json({
      success: true,
      message: 'Daily Work Report submitted. Check-out is now unlocked.',
      report,
    });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'A Daily Work Report has already been submitted for today (India time).' });
    console.error('Submit daily report error:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit daily work report.' });
  }
};

export const listDailyReports = async (req, res) => {
  if (!['super_admin', 'admin', 'team_lead'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Not authorized to view organization daily reports.' });
  }
  try {
    await initializeDailyReportsTable();
    const isTeamLead = req.user.role === 'team_lead';
    const result = await pool.query(
      `SELECT report.* FROM daily_work_reports report
       WHERE ($1::boolean=FALSE OR report.employee_code IN (
         SELECT member.employee_code FROM employees lead
         JOIN employees member ON member.team_id=lead.team_id OR member.reporting_manager_id=lead.employee_code
         WHERE lead.user_id=$2 AND member.user_id IS DISTINCT FROM lead.user_id
       ))
       ORDER BY report.report_date DESC, report.submitted_at DESC LIMIT 200`,
      [isTeamLead, req.user.id],
    );
    return res.json({
      success: true,
      reports: result.rows.map(mapReportRow),
    });
  } catch (error) {
    console.error('List daily reports error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load daily work reports.' });
  }
};
