import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import 'dotenv/config';
import { recordActivity } from '../services/activityLogService.js';
import { emitDomainEvent, SOCKET_EVENTS } from '../services/socketService.js';
import { sendWelcomeEmail } from '../services/emailService.js';
import { notifyUserIds } from '../services/notificationService.js';
import pool from '../config/postgres.js';
import { initializeSettingsTable } from './settingsController.js';
import { getOrgToday } from '../utils/orgDateTime.js';

const PROTECTED_ROLES = new Set(['Super Admin', 'Admin']);
const ALLOWED_OPERATIONAL_ROLES = new Set(['Employee', 'Team Lead']);
const ALLOWED_STATUSES = new Set(['Active', 'Inactive']);

const toUserRole = (operationalRole) =>
  operationalRole === 'Team Lead' ? 'team_lead' : 'employee';

const buildInitials = (fullName = '') => {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BZ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const todayIso = () => getOrgToday();

const mapEmployeeRow = (row) => ({
  id: row.employee_code,
  userId: row.user_id,
  fullName: row.full_name,
  initials: row.initials,
  avatarUrl: row.avatar_url || null,
  email: row.email,
  contactNumber: row.contact_number || '',
  designation: row.designation,
  department: row.department,
  teamId: row.team_id || '',
  teamName: row.team_name || '',
  role: row.role,
  reportingManagerId: row.reporting_manager_id || '',
  reportingManagerName: row.reporting_manager_name || 'Leadership',
  joiningDate: row.joining_date || '',
  status: row.status || 'Active',
  responsibilities: Array.isArray(row.responsibilities) ? row.responsibilities : [],
  taskMetrics: row.task_metrics || {
    totalAssigned: 0,
    completed: 0,
    pending: 0,
    overdue: 0,
  },
  monthlyAttendance: row.monthly_attendance || {
    monthLabel: 'December 2026',
    present: 0,
    absent: 0,
    leave: 0,
    halfDay: 0,
    wfh: 0,
  },
  recentActivity: Array.isArray(row.recent_activity) ? row.recent_activity : [],
});

const generateNextEmployeeCode = async (client) => {
  const result = await client.query(
    `SELECT employee_code FROM employees WHERE employee_code ~ '^EMP-[0-9]+$'`,
  );
  let maxNumber = 1000;
  for (const row of result.rows) {
    const num = Number.parseInt(row.employee_code.replace('EMP-', ''), 10);
    if (!Number.isNaN(num) && num > maxNumber) {
      maxNumber = num;
    }
  }
  return `EMP-${maxNumber + 1}`;
};

export const listEmployees = async (req, res) => {
  try {
    await initializeSettingsTable();
    const result =
      req.user?.role === 'team_lead'
        ? await pool.query(
            `SELECT e.*, COALESCE(NULLIF(us.avatar_url, ''), NULLIF(e.avatar_url, '')) AS avatar_url
             FROM employees e
             LEFT JOIN user_settings us ON us.user_id = e.user_id
             JOIN employees lead ON lead.user_id = $1
             WHERE e.user_id = $1
                OR e.reporting_manager_id = lead.employee_code
                OR (lead.team_id IS NOT NULL AND lead.team_id <> '' AND e.team_id = lead.team_id)
             ORDER BY e.employee_code ASC, e.created_at ASC`,
            [req.user.id],
          )
        : await pool.query(
            `SELECT e.*, COALESCE(NULLIF(us.avatar_url, ''), NULLIF(e.avatar_url, '')) AS avatar_url
             FROM employees e
             LEFT JOIN user_settings us ON us.user_id = e.user_id
             ORDER BY e.employee_code ASC, e.created_at ASC`,
          );

    return res.status(200).json({
      success: true,
      employees: result.rows.map(mapEmployeeRow),
    });
  } catch (error) {
    console.error('List employees error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load employees from database.',
    });
  }
};

export const createEmployee = async (req, res) => {
  const {
    id,
    fullName,
    email,
    contactNumber,
    designation,
    department,
    role,
    teamId,
    teamName,
    reportingManagerId,
    reportingManagerName,
    joiningDate,
    avatarUrl,
  } = req.body || {};

  const trimmedName = String(fullName || '').trim();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const trimmedDesignation = String(designation || '').trim();
  const trimmedDepartment = String(department || '').trim();
  const requestedRole = String(role || 'Employee').trim();

  if (!trimmedName || !normalizedEmail || !trimmedDesignation || !trimmedDepartment) {
    return res.status(400).json({
      success: false,
      message: 'Full name, email, designation, and department are required.',
    });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a valid email address.',
    });
  }

  if (!ALLOWED_OPERATIONAL_ROLES.has(requestedRole)) {
    return res.status(403).json({
      success: false,
      message: 'Only Employee or Team Lead accounts can be created from Employee Management.',
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const duplicateEmp = await client.query(
      `SELECT employee_code FROM employees WHERE LOWER(email) = $1 LIMIT 1`,
      [normalizedEmail],
    );
    if (duplicateEmp.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: 'An employee with this email address already exists.',
      });
    }

    const duplicateUser = await client.query(
      `SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1`,
      [normalizedEmail],
    );
    if (duplicateUser.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: 'A user account with this email address already exists.',
      });
    }

    let employeeCode = String(id || '').trim();
    if (employeeCode) {
      const codeExists = await client.query(
        `SELECT 1 FROM employees WHERE employee_code = $1 LIMIT 1`,
        [employeeCode],
      );
      if (codeExists.rows.length > 0) {
        employeeCode = await generateNextEmployeeCode(client);
      }
    } else {
      employeeCode = await generateNextEmployeeCode(client);
    }

    const userId = crypto.randomUUID();
    const employeeUuid = crypto.randomUUID();
    const tempPassword = process.env.DEFAULT_EMPLOYEE_PASSWORD || 'BizTask@123';
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    await client.query(
      `INSERT INTO users (
        id,
        "fullName",
        email,
        "contactNumber",
        "passwordHash",
        role,
        "accountStatus",
        "mustChangePassword",
        "isInitialSuperAdmin",
        "createdAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, 'Active', true, false, NOW())`,
      [
        userId,
        trimmedName,
        normalizedEmail,
        String(contactNumber || '').trim() || null,
        passwordHash,
        toUserRole(requestedRole),
      ],
    );

    const initials = buildInitials(trimmedName);
    const defaultResponsibilities =
      requestedRole === 'Team Lead'
        ? [
            `Lead daily execution for ${teamName || trimmedDepartment}`,
            'Review team deliverables and unblock tasks',
          ]
        : [
            `Deliver assigned ${trimmedDepartment} tasks on schedule`,
            'Maintain daily work updates and collaboration',
          ];

    const defaultTaskMetrics = {
      totalAssigned: 0,
      completed: 0,
      pending: 0,
      overdue: 0,
    };

    const defaultAttendance = {
      monthLabel: 'December 2026',
      present: 0,
      absent: 0,
      leave: 0,
      halfDay: 0,
      wfh: 0,
    };

    const recentActivity = [
      {
        id: `ea-${Date.now()}`,
        title: 'Account created by Super Admin',
        detail: `Onboarded to ${trimmedDepartment} (${teamName || 'Unassigned'})`,
        timestamp: todayIso(),
      },
    ];

    const insertResult = await client.query(
      `INSERT INTO employees (
        id,
        employee_code,
        user_id,
        full_name,
        initials,
        avatar_url,
        email,
        contact_number,
        designation,
        department,
        team_id,
        team_name,
        role,
        reporting_manager_id,
        reporting_manager_name,
        joining_date,
        status,
        responsibilities,
        task_metrics,
        monthly_attendance,
        recent_activity,
        created_at,
        updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
        'Active', $17::jsonb, $18::jsonb, $19::jsonb, $20::jsonb, NOW(), NOW()
      )
      RETURNING *`,
      [
        employeeUuid,
        employeeCode,
        userId,
        trimmedName,
        initials,
        avatarUrl || null,
        normalizedEmail,
        String(contactNumber || '').trim() || null,
        trimmedDesignation,
        trimmedDepartment,
        String(teamId || '').trim() || null,
        String(teamName || '').trim() || null,
        requestedRole,
        String(reportingManagerId || '').trim() || null,
        String(reportingManagerName || '').trim() || 'Leadership',
        String(joiningDate || '').trim() || todayIso(),
        JSON.stringify(defaultResponsibilities),
        JSON.stringify(defaultTaskMetrics),
        JSON.stringify(defaultAttendance),
        JSON.stringify(recentActivity),
      ],
    );

    await client.query('COMMIT');

    recordActivity(req, {
      module: 'Users', action: 'user_created', entityId: employeeCode,
      description: `Created user account for ${trimmedName}.`,
      newValue: { userId, employeeCode, fullName: trimmedName, role: requestedRole, status: 'Active', teamId: teamId || null },
    });

    emitDomainEvent({
      eventType: SOCKET_EVENTS.EMPLOYEE_CREATED,
      entityId: employeeCode,
      actorUserId: req.user?.id,
      rooms: ['org:management', ...(teamId ? [`team:${teamId}`] : [])],
      scope: { teamId: teamId || null, department: trimmedDepartment },
      summary: { employeeCode, fullName: trimmedName, role: requestedRole },
    });

    let emailDelivery = { sent: false };
    try {
      const emailResult = await sendWelcomeEmail({
        userId,
        fullName: trimmedName,
        email: normalizedEmail,
        role: toUserRole(requestedRole),
      });
      emailDelivery = { sent: true, messageId: emailResult.messageId };
    } catch (emailError) {
      console.error('Welcome email failed after account creation.', {
        userId,
        role: toUserRole(requestedRole),
        error: emailError.message,
        details: emailError.details || null,
      });
      emailDelivery = { sent: false, error: emailError.message };
    }

    return res.status(201).json({
      success: true,
      message: emailDelivery.sent
        ? 'Employee added successfully and welcome email sent.'
        : `Employee added successfully, but welcome email failed: ${emailDelivery.error}`,
      emailDelivery,
      employee: mapEmployeeRow(insertResult.rows[0]),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Create employee error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create employee.',
    });
  } finally {
    client.release();
  }
};

export const resendEmployeeInvite = async (req, res) => {
  const employeeCode = String(req.params.id || '').trim();
  if (!employeeCode) {
    return res.status(400).json({ success: false, message: 'Employee ID is required.' });
  }

  try {
    const result = await pool.query(
      `SELECT u.id AS user_id, u."fullName" AS full_name, u.email, u.role,
              u."accountStatus" AS account_status, u."mustChangePassword" AS must_change_password
       FROM employees e
       JOIN users u ON u.id = e.user_id
       WHERE e.employee_code = $1
       LIMIT 1`,
      [employeeCode],
    );
    const account = result.rows[0];
    if (!account) {
      return res.status(404).json({ success: false, message: 'Employee account was not found.' });
    }
    if (account.account_status !== 'Active' || !account.must_change_password) {
      return res.status(409).json({
        success: false,
        message: 'An invitation can only be resent while the active account is awaiting password setup.',
      });
    }

    const emailResult = await sendWelcomeEmail({
      userId: account.user_id,
      fullName: account.full_name,
      email: account.email,
      role: account.role,
    });
    return res.json({
      success: true,
      message: 'Invitation email sent successfully.',
      emailDelivery: { sent: true, messageId: emailResult.messageId },
    });
  } catch (error) {
    console.error('Employee invitation resend failed.', {
      employeeCode,
      userId: error?.details?.userId || null,
      error: error.message,
      details: error.details || null,
    });
    return res.status(502).json({
      success: false,
      message: `Invitation email failed: ${error.message}`,
    });
  }
};

export const updateEmployee = async (req, res) => {
  const employeeCode = String(req.params.id || '').trim();
  const {
    fullName,
    email,
    contactNumber,
    designation,
    department,
    role,
    teamId,
    teamName,
    reportingManagerId,
    reportingManagerName,
    joiningDate,
    avatarUrl,
  } = req.body || {};

  const trimmedName = String(fullName || '').trim();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const trimmedDesignation = String(designation || '').trim();
  const trimmedDepartment = String(department || '').trim();
  const requestedRole = String(role || 'Employee').trim();

  if (!trimmedName || !normalizedEmail || !trimmedDesignation || !trimmedDepartment) {
    return res.status(400).json({
      success: false,
      message: 'Full name, email, designation, and department are required.',
    });
  }

  if (!ALLOWED_OPERATIONAL_ROLES.has(requestedRole)) {
    return res.status(403).json({
      success: false,
      message: 'Role can only be set to Employee or Team Lead.',
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query(
      `SELECT * FROM employees WHERE employee_code = $1 LIMIT 1`,
      [employeeCode],
    );
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        success: false,
        message: 'Employee not found.',
      });
    }

    const existing = existingRes.rows[0];
    if (PROTECTED_ROLES.has(existing.role)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: 'Super Admin and Admin accounts are protected and cannot be modified.',
      });
    }

    const duplicateEmp = await client.query(
      `SELECT employee_code FROM employees WHERE LOWER(email) = $1 AND employee_code <> $2 LIMIT 1`,
      [normalizedEmail, employeeCode],
    );
    if (duplicateEmp.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        success: false,
        message: 'Another employee already uses this email address.',
      });
    }

    if (existing.user_id) {
      const duplicateUser = await client.query(
        `SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1`,
        [normalizedEmail, existing.user_id],
      );
      if (duplicateUser.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          success: false,
          message: 'Another user account already uses this email address.',
        });
      }
    }

    const prevActivity = Array.isArray(existing.recent_activity) ? existing.recent_activity : [];
    const nextActivity = [
      {
        id: `ea-${Date.now()}`,
        title: 'Profile details updated',
        detail: `Department: ${trimmedDepartment} · Role: ${requestedRole}`,
        timestamp: todayIso(),
      },
      ...prevActivity.slice(0, 9),
    ];

    const updatedRes = await client.query(
      `UPDATE employees
       SET full_name = $1,
           initials = $2,
           avatar_url = $3,
           email = $4,
           contact_number = $5,
           designation = $6,
           department = $7,
           team_id = $8,
           team_name = $9,
           role = $10,
           reporting_manager_id = $11,
           reporting_manager_name = $12,
           joining_date = $13,
           recent_activity = $14::jsonb,
           updated_at = NOW()
       WHERE employee_code = $15
       RETURNING *`,
      [
        trimmedName,
        buildInitials(trimmedName),
        avatarUrl !== undefined ? avatarUrl : existing.avatar_url,
        normalizedEmail,
        String(contactNumber || '').trim() || null,
        trimmedDesignation,
        trimmedDepartment,
        String(teamId || '').trim() || null,
        String(teamName || '').trim() || null,
        requestedRole,
        String(reportingManagerId || '').trim() || null,
        String(reportingManagerName || '').trim() || 'Leadership',
        String(joiningDate || '').trim() || existing.joining_date,
        JSON.stringify(nextActivity),
        employeeCode,
      ],
    );

    if (existing.user_id) {
      await client.query(
        `UPDATE users
         SET "fullName" = $1,
             email = $2,
             "contactNumber" = $3,
             role = $4
         WHERE id = $5`,
        [
          trimmedName,
          normalizedEmail,
          String(contactNumber || '').trim() || null,
          toUserRole(requestedRole),
          existing.user_id,
        ],
      );
      if (avatarUrl !== undefined) {
        await client.query(
          `UPDATE user_settings SET avatar_url = $1, updated_at = NOW() WHERE user_id = $2`,
          [avatarUrl || null, existing.user_id],
        );
      }
    }

    await client.query('COMMIT');

    recordActivity(req, {
      module: 'Users', action: 'user_updated', entityId: employeeCode,
      description: `Updated user account for ${trimmedName}.`,
      oldValue: { fullName: existing.full_name, role: existing.role, teamId: existing.team_id, status: existing.status },
      newValue: { fullName: trimmedName, role: requestedRole, teamId: teamId || null, status: existing.status },
    });

    emitDomainEvent({
      eventType: SOCKET_EVENTS.EMPLOYEE_UPDATED,
      entityId: employeeCode,
      actorUserId: req.user?.id,
      rooms: [
        'org:management',
        `employee:${employeeCode}`,
        ...(existing.user_id ? [`user:${existing.user_id}`] : []),
        ...(teamId ? [`team:${teamId}`] : []),
        ...(existing.team_id ? [`team:${existing.team_id}`] : []),
      ],
      scope: { teamId: teamId || null, department: trimmedDepartment },
      summary: { employeeCode, fullName: trimmedName, role: requestedRole },
    });

    return res.status(200).json({
      success: true,
      message: 'Employee updated successfully.',
      employee: mapEmployeeRow(updatedRes.rows[0]),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Update employee error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update employee.',
    });
  } finally {
    client.release();
  }
};

export const updateEmployeeStatus = async (req, res) => {
  const employeeCode = String(req.params.id || '').trim();
  const nextStatus = String(req.body?.status || '').trim();

  if (!ALLOWED_STATUSES.has(nextStatus)) {
    return res.status(400).json({
      success: false,
      message: 'Status must be Active or Inactive.',
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query(
      `SELECT * FROM employees WHERE employee_code = $1 LIMIT 1`,
      [employeeCode],
    );
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        success: false,
        message: 'Employee not found.',
      });
    }

    const existing = existingRes.rows[0];
    if (PROTECTED_ROLES.has(existing.role)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: 'Super Admin and Admin accounts are protected and cannot be deactivated.',
      });
    }

    const prevActivity = Array.isArray(existing.recent_activity) ? existing.recent_activity : [];
    const nextActivity = [
      {
        id: `ea-${Date.now()}`,
        title: `Account ${nextStatus === 'Active' ? 'activated' : 'deactivated'}`,
        detail: 'Status updated by Super Admin',
        timestamp: todayIso(),
      },
      ...prevActivity.slice(0, 9),
    ];

    const updatedRes = await client.query(
      `UPDATE employees
       SET status = $1,
           recent_activity = $2::jsonb,
           updated_at = NOW()
       WHERE employee_code = $3
       RETURNING *`,
      [nextStatus, JSON.stringify(nextActivity), employeeCode],
    );

    if (existing.user_id) {
      await client.query(
        `UPDATE users SET "accountStatus" = $1 WHERE id = $2`,
        [nextStatus, existing.user_id],
      );
    }

    await client.query('COMMIT');

    recordActivity(req, {
      module: 'Users', action: 'user_status_changed', entityId: employeeCode,
      description: `Changed account status to ${nextStatus}.`,
      oldValue: { status: existing.status }, newValue: { status: nextStatus },
    });
    if (existing.user_id) notifyUserIds([existing.user_id], {
      type: 'security_account_status_changed', mandatory: true,
      title: `Your account was ${nextStatus === 'Active' ? 'activated' : 'deactivated'}`,
      body: `A BizTask administrator changed your account status to ${nextStatus}.`,
      module: 'Security', entityId: existing.user_id, targetRoute: 'settings',
      dedupeKey: `security:account-status:${existing.user_id}:${nextStatus}:${Date.now()}`,
    });

    emitDomainEvent({
      eventType: SOCKET_EVENTS.EMPLOYEE_UPDATED,
      entityId: employeeCode,
      actorUserId: req.user?.id,
      rooms: [
        'org:management',
        `employee:${employeeCode}`,
        ...(existing.user_id ? [`user:${existing.user_id}`] : []),
        ...(existing.team_id ? [`team:${existing.team_id}`] : []),
      ],
      scope: { teamId: existing.team_id || null },
      summary: { employeeCode, status: nextStatus },
    });

    return res.status(200).json({
      success: true,
      message: `Employee status updated to ${nextStatus}.`,
      employee: mapEmployeeRow(updatedRes.rows[0]),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Update employee status error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update employee status.',
    });
  } finally {
    client.release();
  }
};

export const updateEmployeeRole = async (req, res) => {
  const employeeCode = String(req.params.id || '').trim();
  const nextRole = String(req.body?.role || '').trim();

  if (!ALLOWED_OPERATIONAL_ROLES.has(nextRole)) {
    return res.status(403).json({
      success: false,
      message: 'Operational role can only be changed between Employee and Team Lead.',
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query(
      `SELECT * FROM employees WHERE employee_code = $1 LIMIT 1`,
      [employeeCode],
    );
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        success: false,
        message: 'Employee not found.',
      });
    }

    const existing = existingRes.rows[0];
    if (PROTECTED_ROLES.has(existing.role)) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: 'Super Admin and Admin accounts are protected and cannot be modified.',
      });
    }

    const nextReportingManagerName =
      nextRole === 'Team Lead'
        ? 'Leadership'
        : existing.reporting_manager_name === 'Leadership'
          ? 'Team Lead'
          : existing.reporting_manager_name;

    const prevActivity = Array.isArray(existing.recent_activity) ? existing.recent_activity : [];
    const nextActivity = [
      {
        id: `ea-${Date.now()}`,
        title: `Role changed to ${nextRole}`,
        detail: 'Operational role updated by Super Admin',
        timestamp: todayIso(),
      },
      ...prevActivity.slice(0, 9),
    ];

    const updatedRes = await client.query(
      `UPDATE employees
       SET role = $1,
           reporting_manager_name = $2,
           recent_activity = $3::jsonb,
           updated_at = NOW()
       WHERE employee_code = $4
       RETURNING *`,
      [nextRole, nextReportingManagerName, JSON.stringify(nextActivity), employeeCode],
    );

    if (existing.user_id) {
      await client.query(
        `UPDATE users SET role = $1 WHERE id = $2`,
        [toUserRole(nextRole), existing.user_id],
      );
    }

    await client.query('COMMIT');

    recordActivity(req, {
      module: 'Users', action: 'user_role_changed', entityId: employeeCode,
      description: `Changed operational role to ${nextRole}.`,
      oldValue: { role: existing.role }, newValue: { role: nextRole },
    });

    emitDomainEvent({
      eventType: SOCKET_EVENTS.EMPLOYEE_UPDATED,
      entityId: employeeCode,
      actorUserId: req.user?.id,
      rooms: [
        'org:management',
        `employee:${employeeCode}`,
        ...(existing.user_id ? [`user:${existing.user_id}`] : []),
        ...(existing.team_id ? [`team:${existing.team_id}`] : []),
      ],
      scope: { teamId: existing.team_id || null },
      summary: { employeeCode, role: nextRole },
    });

    return res.status(200).json({
      success: true,
      message: `Employee role updated to ${nextRole}.`,
      employee: mapEmployeeRow(updatedRes.rows[0]),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Update employee role error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update employee role.',
    });
  } finally {
    client.release();
  }
};

export const updatePortalUserStatus = async (req, res) => {
  const status = String(req.body?.status || '').trim();
  if (!['Active', 'Inactive'].includes(status)) return res.status(400).json({ success: false, message: 'Status must be Active or Inactive.' });
  const userId = String(req.params.userId || '').trim();
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const found = await db.query('SELECT id, "fullName", role, "accountStatus" FROM users WHERE id=$1 FOR UPDATE', [userId]);
    if (!found.rowCount) { await db.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'User account not found.' }); }
    const account = found.rows[0];
    if (['super_admin', 'admin'].includes(account.role)) { await db.query('ROLLBACK'); return res.status(403).json({ success: false, message: 'Administrator accounts are protected.' }); }
    await db.query('UPDATE users SET "accountStatus"=$1 WHERE id=$2', [status, userId]);
    await db.query('UPDATE employees SET status=$1 WHERE user_id=$2', [status, userId]);
    await db.query(`UPDATE client_management_records SET payload=jsonb_set(payload,'{status}',to_jsonb($1::text),TRUE), updated_at=NOW()
      WHERE record_type='client' AND LOWER(payload->>'email')=LOWER((SELECT email FROM users WHERE id=$2))`, [status, userId]);
    await db.query('COMMIT');
    recordActivity(req, { module: 'Users', action: 'user_status_changed', entityId: userId, description: `Changed ${account.fullName} account status to ${status}.`, oldValue: { accountStatus: account.accountStatus }, newValue: { accountStatus: status } });
    return res.json({ success: true, account: { id: userId, accountStatus: status } });
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    console.error('Update portal user status error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update account status.' });
  } finally { db.release(); }
};

export const resetPortalUserPassword = async (req, res) => {
  const userId = String(req.params.userId || '').trim();
  try {
    const result = await pool.query('SELECT id, "fullName", email, role, "passwordHash", "accountStatus", "mustChangePassword" FROM users WHERE id=$1 LIMIT 1', [userId]);
    const account = result.rows[0];
    if (!account) return res.status(404).json({ success: false, message: 'User account not found.' });
    if (['super_admin', 'admin'].includes(account.role)) return res.status(403).json({ success: false, message: 'Administrator passwords cannot be reset from this panel.' });
    const temporaryHash = await bcrypt.hash(crypto.randomBytes(32).toString('base64url'), 12);
    await pool.query('UPDATE users SET "passwordHash"=$1,"accountStatus"=\'Active\',"mustChangePassword"=TRUE WHERE id=$2', [temporaryHash, userId]);
    try {
      await sendWelcomeEmail({ userId: account.id, fullName: account.fullName, email: account.email, role: account.role });
    } catch (error) {
      await pool.query('UPDATE users SET "passwordHash"=$1,"accountStatus"=$2,"mustChangePassword"=$3 WHERE id=$4', [account.passwordHash, account.accountStatus, account.mustChangePassword, userId]).catch(() => {});
      return res.status(502).json({ success: false, message: `Password reset email failed; the existing account credentials were restored. ${error.message}` });
    }
    recordActivity(req, { module: 'Users', action: 'user_password_reset', entityId: userId, description: `Issued a password setup link for ${account.fullName}.` });
    return res.json({ success: true, message: 'Password setup link sent.' });
  } catch (error) {
    console.error('Reset portal user password error:', error);
    return res.status(500).json({ success: false, message: 'Failed to reset account password.' });
  }
};
