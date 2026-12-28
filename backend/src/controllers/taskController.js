import crypto from 'crypto';
import 'dotenv/config';
import { recordActivity } from '../services/activityLogService.js';
import { notifyTaskRecipients } from '../services/notificationService.js';
import { awardPerformancePoints, SCORE_WEIGHTS } from '../services/performanceService.js';
import { emitDomainEvent, SOCKET_EVENTS } from '../services/socketService.js';
import pool from '../config/postgres.js';
import { formatPgDate, getOrgToday, isValidDateString } from '../utils/orgDateTime.js';
import { deleteTaskDeliverable, readTaskDeliverable, saveTaskDeliverable, sanitizeDeliverableName } from '../services/taskDeliverableStorage.js';

let extraColumnsReady;
const ensureTaskExtraColumns = () =>
  (extraColumnsReady ||= pool.query(`
    CREATE TABLE IF NOT EXISTS client_management_records (
      id TEXT PRIMARY KEY,
      record_type TEXT NOT NULL CHECK (record_type IN ('client', 'onboarding')),
      payload JSONB NOT NULL,
      deleted BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE tasks
      ADD COLUMN IF NOT EXISTS "isPersonal" BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS "category" TEXT,
      ADD COLUMN IF NOT EXISTS "ownerUserId" UUID REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS "progress" INTEGER NOT NULL DEFAULT 0;
  `));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PRIORITY_TO_DB = {
  High: 'high',
  Medium: 'medium',
  Low: 'low',
  high: 'high',
  medium: 'medium',
  low: 'low',
};

const PRIORITY_TO_UI = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const STATUS_TO_DB = {
  Pending: 'pending',
  'In Progress': 'in_progress',
  Submitted: 'submitted',
  'Internal Review': 'internal_review',
  'Changes Requested': 'changes_requested',
  'Client Review': 'client_review',
  Completed: 'completed',
  pending: 'pending',
  in_progress: 'in_progress',
  submitted: 'submitted',
  internal_review: 'internal_review',
  changes_requested: 'changes_requested',
  client_review: 'client_review',
  completed: 'completed',
};

const STATUS_TO_UI = {
  pending: 'Pending',
  in_progress: 'In Progress',
  submitted: 'Submitted',
  internal_review: 'Internal Review',
  changes_requested: 'Changes Requested',
  client_review: 'Client Review',
  completed: 'Completed',
};

const toIsoDateOnly = (value) => formatPgDate(value);

const getTaskToday = () => getOrgToday();

const isValidDateOnly = (value) => isValidDateString(value);

const taskDateValidationMessage = 'Task dates cannot be in the past. Choose today or a future date.';

const mapTaskRow = (row) => ({
  id: row.taskId,
  dbId: row.id,
  title: row.title,
  description: row.description || '',
  department: row.department,
  // Client portal accounts are linked to client_management_records IDs. Keep
  // the original task client code as the public ID; the relational client UUID
  // can be different and is used only for internal database joins.
  clientId: row.clientCode || row.clientId || null,
  clientName: row.clientName || (row.clientId || row.clientCode ? 'Client' : null),
  projectId: row.projectId || row.projectCode || '',
  projectName: row.projectName || '',
  teamId: row.teamId || null,
  teamLeadId: row.teamLeadCode || row.teamLeadId,
  teamLeadUserId: row.teamLeadId || null,
  teamLeadName: row.teamLeadName || 'Team Lead',
  assignedEmployee: row.assignedEmployee || null,
  assignedEmployeeId: row.assignedEmployeeId || null,
  priority: PRIORITY_TO_UI[row.priority] || 'Medium',
  status: STATUS_TO_UI[row.status] || 'Pending',
  startDate: toIsoDateOnly(row.startDate),
  dueDate: toIsoDateOnly(row.dueDate),
  clientApprovalRequired: Boolean(row.clientApprovalRequired),
  clientChangesRequested: Boolean(row.clientChangesRequested),
  attachments: Array.isArray(row.attachments) ? row.attachments : [],
  deliverables: Array.isArray(row.deliverables) ? row.deliverables : [],
  reviewHistory: Array.isArray(row.reviewHistory) ? row.reviewHistory : [],
  timeline: Array.isArray(row.timeline) ? row.timeline : [],
  isPersonal: Boolean(row.isPersonal),
  category: row.category || '',
  ownerUserId: row.ownerUserId || null,
  progress: Number.isFinite(Number(row.progress)) ? Number(row.progress) : 0,
  createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
  updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
});

const mapClientTaskRow = (row) => {
  const task = mapTaskRow(row);
  return {
    ...task,
    reviewHistory: task.reviewHistory.filter((review) => /\(Client\)/i.test(String(review.reviewer || ''))),
    timeline: task.timeline.filter((event) => /client|changes requested/i.test(String(event.text || ''))),
  };
};

const generateNextTaskCode = async () => {
  const result = await pool.query(
    `SELECT "taskId" FROM tasks WHERE "taskId" ~ '^TSK-[0-9]+$'`,
  );
  let maxNumber = 1050;
  for (const row of result.rows) {
    const num = Number.parseInt(row.taskId.replace('TSK-', ''), 10);
    if (!Number.isNaN(num) && num > maxNumber) {
      maxNumber = num;
    }
  }
  return `TSK-${maxNumber + 1}`;
};

const resolveOptionalUuid = async (tableName, rawValue) => {
  if (!rawValue || !UUID_RE.test(String(rawValue))) return null;
  const res = await pool.query(
    `SELECT id FROM ${tableName} WHERE id = $1 LIMIT 1`,
    [String(rawValue)],
  );
  return res.rows[0]?.id || null;
};

const resolveTeamLeadUserId = async (rawTeamLeadId, teamLeadName, fallbackUserId) => {
  if (rawTeamLeadId && UUID_RE.test(String(rawTeamLeadId))) {
    const byId = await pool.query(`SELECT id FROM users WHERE id = $1 LIMIT 1`, [
      String(rawTeamLeadId),
    ]);
    if (byId.rows[0]?.id) return byId.rows[0].id;
  }

  if (rawTeamLeadId) {
    const byEmp = await pool.query(
      `SELECT user_id FROM employees WHERE employee_code = $1 AND user_id IS NOT NULL LIMIT 1`,
      [String(rawTeamLeadId)],
    );
    if (byEmp.rows[0]?.user_id) return byEmp.rows[0].user_id;
  }

  if (teamLeadName) {
    const byName = await pool.query(
      `SELECT id FROM users WHERE LOWER("fullName") = LOWER($1) LIMIT 1`,
      [String(teamLeadName).trim()],
    );
    if (byName.rows[0]?.id) return byName.rows[0].id;
  }

  if (fallbackUserId && UUID_RE.test(String(fallbackUserId))) {
    const byFallback = await pool.query(`SELECT id FROM users WHERE id = $1 LIMIT 1`, [
      String(fallbackUserId),
    ]);
    if (byFallback.rows[0]?.id) return byFallback.rows[0].id;
  }

  const anyUser = await pool.query(`SELECT id FROM users ORDER BY "createdAt" ASC LIMIT 1`);
  return anyUser.rows[0]?.id || null;
};

const getTaskScope = (user) => {
  if (['super_admin', 'admin'].includes(user?.role)) {
    return {
      clause: 'TRUE',
      params: [],
    };
  }
  if (user?.role === 'team_lead') {
    return {
      clause: `(
        task."teamLeadId" = $1
        OR task."ownerUserId" = $1
        OR EXISTS (
          SELECT 1 FROM employees member
          JOIN employees lead ON lead.user_id = $1
          WHERE (member.user_id = task."employeeId" OR member.user_id = task."ownerUserId"
            OR (task."employeeId" IS NULL AND LOWER(member.full_name) = LOWER(task."assignedEmployee")))
            AND (member.team_id = lead.team_id OR member.reporting_manager_id = lead.employee_code)
        )
      )`,
      params: [user.id],
    };
  }
  if (user?.role === 'employee') {
    return {
      clause: `(
        EXISTS (
          SELECT 1 FROM employees scoped_employee
          WHERE scoped_employee.user_id = $1 AND (task."employeeId" = $1
            OR (task."employeeId" IS NULL AND LOWER(scoped_employee.full_name) = LOWER(task."assignedEmployee")))
        )
        OR task."ownerUserId" = $1
      )`,
      params: [user.id],
    };
  }
  if (user?.role === 'client') return { clause: `COALESCE(task."isPersonal", FALSE) = FALSE AND EXISTS (SELECT 1 FROM client_management_records scoped_client
    JOIN users scoped_user ON scoped_user.id=$1
    WHERE scoped_client.record_type='client' AND scoped_client.deleted=FALSE
      AND LOWER(scoped_client.payload->>'email')=LOWER(scoped_user.email)
      AND (task."clientCode"=scoped_client.id OR task."clientId"::text=scoped_client.id OR LOWER(task."clientName")=LOWER(scoped_client.payload->>'companyName')))`, params: [user.id] };
  return { clause: 'FALSE', params: [] };
};

export const uploadTaskDeliverable = async (req, res) => {
  let savedFile = null;
  try {
    if (!['employee', 'team_lead'].includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: 'Only the assigned employee or team lead can upload task deliverables.' });
    }
    const lookup = String(req.params.id || '').trim();
    const deliverableId = String(req.headers['x-deliverable-id'] || '').trim();
    const originalName = String(req.headers['x-file-name'] || '').trim();
    if (!deliverableId || !originalName || !Buffer.isBuffer(req.body)) {
      return res.status(400).json({ success: false, message: 'A file, filename, and deliverable ID are required.' });
    }
    const scope = getTaskScope(req.user);
    const taskRes = await pool.query(
      `SELECT task.* FROM tasks task WHERE (task.id::text=$${scope.params.length + 1} OR task."taskId"=$${scope.params.length + 1}) AND ${scope.clause} LIMIT 1`,
      [...scope.params, lookup],
    );
    if (!taskRes.rowCount) return res.status(404).json({ success: false, message: 'Task not found or access denied.' });
    const task = taskRes.rows[0];
    const assignedToUser = task.employeeId
      ? String(task.employeeId) === String(req.user.id)
      : String(task.assignedEmployee || '').trim().toLowerCase() === String(req.user.username || '').trim().toLowerCase();
    const teamLeadOwnsTask = req.user.role === 'team_lead' && (
      String(task.teamLeadId || '') === String(req.user.id) ||
      (task.isPersonal && String(task.ownerUserId || '') === String(req.user.id))
    );
    const personalOwner = task.isPersonal && String(task.ownerUserId || '') === String(req.user.id);
    if (!assignedToUser && !teamLeadOwnsTask && !personalOwner) {
      return res.status(403).json({ success: false, message: 'You are not authorized to upload deliverables for this task.' });
    }
    const existingDeliverables = Array.isArray(task.deliverables) ? task.deliverables : [];
    if (existingDeliverables.some((item) => String(item.id) === deliverableId)) {
      return res.status(409).json({ success: false, message: 'This deliverable has already been uploaded.' });
    }

    let decodedName;
    try {
      decodedName = decodeURIComponent(originalName);
    } catch {
      return res.status(400).json({ success: false, message: 'The uploaded filename is invalid.' });
    }
    savedFile = await saveTaskDeliverable({
      originalName: decodedName,
      mimeType: req.headers['content-type'],
      buffer: req.body,
    });
    const deliverable = {
      id: deliverableId,
      name: savedFile.originalName,
      size: savedFile.fileSize,
      type: savedFile.mimeType,
      storageKey: savedFile.storedKey,
      submittedBy: req.user.username || 'Employee',
      date: new Date().toISOString().slice(0, 10),
    };
    const updated = await pool.query(
      `UPDATE tasks SET deliverables=$2::jsonb, "updatedAt"=NOW() WHERE id=$1 RETURNING id`,
      [task.id, JSON.stringify([...existingDeliverables, deliverable])],
    );
    if (!updated.rowCount) throw new Error('Task was not updated with the uploaded file.');
    return res.status(201).json({ success: true, deliverable });
  } catch (error) {
    if (savedFile?.storedKey) await deleteTaskDeliverable(savedFile.storedKey).catch(() => {});
    console.error('Upload task deliverable error:', error.message);
    return res.status(error.status || 500).json({ success: false, message: error.message || 'Failed to store task deliverable.' });
  }
};

export const downloadTaskDeliverable = async (req, res) => {
  try {
    if (!['super_admin', 'admin', 'team_lead', 'client'].includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: 'You are not authorized to access submitted task files.' });
    }
    const lookup = String(req.params.id || '').trim();
    const deliverableId = String(req.params.deliverableId || '').trim();
    const scope = getTaskScope(req.user);
    const result = await pool.query(
      `SELECT task.* FROM tasks task WHERE (task.id::text=$${scope.params.length + 1} OR task."taskId"=$${scope.params.length + 1}) AND ${scope.clause} LIMIT 1`,
      [...scope.params, lookup],
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Task not found or access denied.' });
    const deliverables = Array.isArray(result.rows[0].deliverables) ? result.rows[0].deliverables : [];
    const deliverable = deliverables.find((item) => String(item.id) === deliverableId);
    if (!deliverable?.storageKey) return res.status(404).json({ success: false, message: 'The submitted file is not available in storage.' });
    if (req.user.role === 'client' && (!result.rows[0].clientApprovalRequired || !['client_review', 'completed', 'changes_requested'].includes(result.rows[0].status))) {
      return res.status(403).json({ success: false, message: 'This deliverable is not available for client review.' });
    }
    const buffer = await readTaskDeliverable(deliverable.storageKey);
    const fileName = sanitizeDeliverableName(deliverable.name);
    const fallbackName = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
    const isInline = req.query.preview === '1' && deliverable.type === 'application/pdf';
    res.setHeader('Content-Type', deliverable.type || 'application/octet-stream');
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Content-Disposition', `${isInline ? 'inline' : 'attachment'}; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buffer);
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(404).json({ success: false, message: 'The submitted file is missing from storage.' });
    console.error('Download task deliverable error:', error.message);
    return res.status(error.status || 500).json({ success: false, message: error.message || 'Failed to retrieve submitted file.' });
  }
};

// GET: All tasks
export const getAllTasks = async (req, res) => {
  try {
    await ensureTaskExtraColumns();
    const scope = getTaskScope(req.user);
    const result = await pool.query(
      `SELECT task.*, assignee.employee_code AS "assignedEmployeeId"
       FROM tasks task
       LEFT JOIN LATERAL (
         SELECT employee.employee_code
         FROM employees employee
         WHERE employee.user_id = task."employeeId"
            OR employee.employee_code = task."assignedEmployee"
            OR LOWER(employee.full_name) = LOWER(task."assignedEmployee")
         ORDER BY CASE WHEN employee.user_id = task."employeeId" THEN 0
                       WHEN employee.employee_code = task."assignedEmployee" THEN 1 ELSE 2 END
         LIMIT 1
       ) assignee ON TRUE
       WHERE ${scope.clause}
       ORDER BY task."createdAt" DESC`, scope.params,
    );
    const tasks = result.rows.map((row) => req.user?.role === 'client' ? mapClientTaskRow(row) : mapTaskRow(row));

    res.status(200).json({
      success: true,
      count: tasks.length,
      tasks,
    });
  } catch (error) {
    console.error('Get tasks error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch tasks.',
    });
  }
};

// GET: Single task by ID (UUID or TSK-xxxx)
export const getTaskById = async (req, res) => {
  try {
    const lookup = String(req.params.id || '').trim();
    const scope = getTaskScope(req.user);
    const result = await pool.query(
      `SELECT task.*, assignee.employee_code AS "assignedEmployeeId"
       FROM tasks task
       LEFT JOIN LATERAL (
         SELECT employee.employee_code
         FROM employees employee
         WHERE employee.user_id = task."employeeId"
            OR employee.employee_code = task."assignedEmployee"
            OR LOWER(employee.full_name) = LOWER(task."assignedEmployee")
         ORDER BY CASE WHEN employee.user_id = task."employeeId" THEN 0
                       WHEN employee.employee_code = task."assignedEmployee" THEN 1 ELSE 2 END
         LIMIT 1
       ) assignee ON TRUE
       WHERE (task.id::text = $${scope.params.length + 1} OR task."taskId" = $${scope.params.length + 1}) AND ${scope.clause} LIMIT 1`,
      [...scope.params, lookup],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Task not found.',
      });
    }

    res.status(200).json({
      success: true,
      task: req.user?.role === 'client' ? mapClientTaskRow(result.rows[0]) : mapTaskRow(result.rows[0]),
    });
  } catch (error) {
    console.error('Get task error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch task.',
    });
  }
};

// POST: Create task
export const createTask = async (req, res) => {
  const isPersonal = Boolean(req.body?.isPersonal);
  if (!isPersonal && !['super_admin', 'admin', 'team_lead'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Only administrators and team leads can create organization tasks.' });
  }
  try {
    await ensureTaskExtraColumns();
    const {
      taskId,
      id: rawId,
      title,
      description,
      department,
      category,
      progress,
      clientId,
      clientName,
      projectId,
      projectName,
      teamId,
      teamLeadId,
      teamLeadName,
      assignedEmployee,
      priority,
      status,
      startDate,
      dueDate,
      clientApprovalRequired,
      attachments,
      deliverables,
      reviewHistory,
      timeline,
    } = req.body || {};

    const resolvedDepartment = isPersonal
      ? String(department || category || 'Personal').trim()
      : String(department || '').trim();

    if (!title || !resolvedDepartment || !dueDate) {
      return res.status(400).json({
        success: false,
        message: 'Title, department, and due date are required.',
      });
    }

    const taskToday = getTaskToday();
    if (!isValidDateOnly(String(dueDate)) || (startDate && !isValidDateOnly(String(startDate)))) {
      return res.status(400).json({ success: false, message: 'Start and due dates must use YYYY-MM-DD format.' });
    }
    if (String(dueDate) < taskToday || (startDate && String(startDate) < taskToday)) {
      return res.status(400).json({ success: false, message: taskDateValidationMessage });
    }
    if (startDate && String(dueDate) < String(startDate)) {
      return res.status(400).json({ success: false, message: 'Due date must be on or after start date.' });
    }

    if (!isPersonal && req.user?.role === 'team_lead') {
      if (!assignedEmployee) return res.status(400).json({ success: false, message: 'Assign the task to an employee in your team.' });
      const member = await pool.query(`SELECT 1 FROM employees lead JOIN employees member
        ON member.team_id=lead.team_id OR member.reporting_manager_id=lead.employee_code
        WHERE lead.user_id=$1 AND (LOWER(member.full_name)=LOWER($2) OR member.employee_code=$2) LIMIT 1`, [req.user.id, String(assignedEmployee).trim()]);
      if (!member.rowCount) return res.status(403).json({ success: false, message: 'Team leads can assign tasks only to their assigned employees.' });
    }

    let resolvedTaskCode = String(taskId || rawId || '').trim();
    if (resolvedTaskCode) {
      const exists = await pool.query(
        `SELECT 1 FROM tasks WHERE "taskId" = $1 LIMIT 1`,
        [resolvedTaskCode],
      );
      if (exists.rows.length > 0) {
        resolvedTaskCode = await generateNextTaskCode();
      }
    } else {
      resolvedTaskCode = await generateNextTaskCode();
    }

    let selfEmp = null;
    if (isPersonal) {
      const selfRes = await pool.query(
        `SELECT e.full_name, e.department, e.team_id, e.team_name, e.reporting_manager_id, e.reporting_manager_name,
                lead.user_id AS lead_user_id
         FROM employees e
         LEFT JOIN employees lead ON lead.employee_code = e.reporting_manager_id
         WHERE e.user_id = $1
         LIMIT 1`,
        [req.user.id],
      );
      selfEmp = selfRes.rows[0] || null;
    }

    const dbClientId = isPersonal ? null : await resolveOptionalUuid('clients', clientId);
    const dbProjectId = isPersonal ? null : await resolveOptionalUuid('projects', projectId);
    const dbTeamId = isPersonal ? null : await resolveOptionalUuid('teams', teamId);
    const dbTeamLeadId = isPersonal
      ? selfEmp?.lead_user_id || req.user.id
      : req.user?.role === 'team_lead'
        ? req.user.id
        : await resolveTeamLeadUserId(teamLeadId, teamLeadName, req.user?.id);

    if (!dbTeamLeadId) {
      return res.status(400).json({
        success: false,
        message: 'No valid user found to assign as Team Lead in database.',
      });
    }

    const createdById =
      req.user?.id && UUID_RE.test(String(req.user.id))
        ? req.user.id
        : dbTeamLeadId;

    const dbPriority = PRIORITY_TO_DB[priority] || 'medium';
    const dbStatus = STATUS_TO_DB[status] || 'pending';

    const defaultTimeline =
      Array.isArray(timeline) && timeline.length > 0
        ? timeline
        : [
            {
              id: `tl-${Date.now()}`,
              text: `Task created and assigned to ${teamLeadName || 'Team Lead'} (${department}).`,
              timestamp: new Date().toLocaleString('en-US', {
                month: 'short',
                day: '2-digit',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              }),
            },
          ];

    const insertResult = await pool.query(
      `INSERT INTO tasks (
        id,
        "taskId",
        title,
        description,
        department,
        "clientId",
        "clientCode",
        "clientName",
        "projectId",
        "projectCode",
        "projectName",
        "teamId",
        "teamLeadId",
        "teamLeadCode",
        "teamLeadName",
        "employeeId",
        "assignedEmployee",
        priority,
        status,
        "startDate",
        "dueDate",
        "clientApprovalRequired",
        "clientChangesRequested",
        attachments,
        deliverables,
        "reviewHistory",
        timeline,
        "isPersonal",
        "category",
        "ownerUserId",
        "progress",
        "createdById",
        "createdAt",
        "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
        (SELECT employee.user_id FROM employees employee
         WHERE employee.employee_code = $16 OR LOWER(employee.full_name) = LOWER($16)
         ORDER BY CASE WHEN employee.employee_code = $16 THEN 0 ELSE 1 END LIMIT 1),
        $16, $17, $18, $19, $20, $21, false,
        $22::jsonb, $23::jsonb, $24::jsonb, $25::jsonb, $26, $27, $28, $29, $30, NOW(), NOW()
      )
      RETURNING *`,
      [
        crypto.randomUUID(),
        resolvedTaskCode,
        String(title).trim(),
        description ? String(description).trim() : null,
        isPersonal ? selfEmp?.department || resolvedDepartment : resolvedDepartment,
        dbClientId,
        isPersonal ? null : clientId ? String(clientId) : null,
        isPersonal ? null : clientName ? String(clientName) : null,
        dbProjectId,
        isPersonal ? null : projectId ? String(projectId) : null,
        isPersonal ? null : projectName ? String(projectName) : null,
        dbTeamId,
        dbTeamLeadId,
        isPersonal ? selfEmp?.reporting_manager_id || null : teamLeadId ? String(teamLeadId) : null,
        isPersonal ? selfEmp?.reporting_manager_name || req.user?.username || 'Self' : teamLeadName ? String(teamLeadName) : null,
        isPersonal ? selfEmp?.full_name || req.user?.username || assignedEmployee || null : assignedEmployee ? String(assignedEmployee) : null,
        dbPriority,
        dbStatus,
        startDate ? new Date(startDate) : null,
        new Date(dueDate),
        isPersonal ? false : Boolean(clientApprovalRequired),
        JSON.stringify(Array.isArray(attachments) ? attachments : []),
        JSON.stringify(Array.isArray(deliverables) ? deliverables : []),
        JSON.stringify(Array.isArray(reviewHistory) ? reviewHistory : []),
        JSON.stringify(defaultTimeline),
        isPersonal,
        category ? String(category).trim() : null,
        isPersonal ? req.user.id : null,
        Number.isFinite(Number(progress)) ? Math.min(100, Math.max(0, Number(progress))) : 0,
        createdById,
      ],
    );

    const createdTask = mapTaskRow(insertResult.rows[0]);
    recordActivity(req, {
      module: 'Tasks', action: 'task_created', entityId: createdTask.id,
      description: `Created ${isPersonal ? 'self-assigned ' : ''}task ${createdTask.title}.`,
      newValue: { title: createdTask.title, status: createdTask.status, priority: createdTask.priority, projectId: createdTask.projectId, clientId: createdTask.clientId, dueDate: createdTask.dueDate },
    });
    if (!isPersonal) {
      if (createdTask.projectId) recordActivity(req, {
        module: 'Projects', action: 'project_task_created', entityId: createdTask.projectId,
        description: `Created task ${createdTask.id} in project ${createdTask.projectName || createdTask.projectId}.`,
        newValue: { taskId: createdTask.id, title: createdTask.title, status: createdTask.status },
      });
      notifyTaskRecipients(createdTask, {
        type: createdTask.projectId ? 'project_task_created' : 'task_assignment', title: 'Task assigned',
        body: `${createdTask.title} was assigned${createdTask.projectName ? ` in ${createdTask.projectName}` : ''}.`,
        module: createdTask.projectId ? 'Projects' : 'Tasks', entityId: createdTask.id, targetRoute: 'tasks', excludeUserId: req.user?.id,
        dedupeKey: `task:${createdTask.id}:created`,
      });
    }

    res.status(201).json({
      success: true,
      message: 'Task created successfully.',
      task: createdTask,
    });

    emitDomainEvent({
      eventType: SOCKET_EVENTS.TASK_CREATED,
      entityId: createdTask.id,
      actorUserId: req.user?.id,
      rooms: [
        'org:management',
        ...(createdTask.teamId ? [`team:${createdTask.teamId}`] : []),
        ...(dbTeamLeadId ? [`user:${dbTeamLeadId}`] : []),
        ...(createdTask.clientId ? [`client:${createdTask.clientId}`] : []),
        'role:employee',
      ],
      scope: { teamId: createdTask.teamId, department: createdTask.department, clientId: createdTask.clientId },
      summary: { id: createdTask.id, title: createdTask.title, status: createdTask.status },
    });
  } catch (error) {
    console.error('Create task error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create task.',
    });
  }
};

// PATCH/PUT: Update task
export const updateTask = async (req, res) => {
  try {
    if (!['super_admin', 'admin', 'team_lead', 'employee'].includes(req.user?.role)) return res.status(403).json({ success: false, message: 'This role cannot update tasks.' });
    const lookup = String(req.params.id || '').trim();
    const existingRes = await pool.query(
      `SELECT * FROM tasks WHERE id::text = $1 OR "taskId" = $1 LIMIT 1`,
      [lookup],
    );

    if (existingRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Task not found.',
      });
    }

    const existing = existingRes.rows[0];
    if (req.user.role === 'team_lead' && !existing.isPersonal && String(existing.teamLeadId || '') !== String(req.user.id)) {
      const assignedToTeam = await pool.query(`SELECT 1 FROM employees lead JOIN employees member
        ON member.team_id=lead.team_id OR member.reporting_manager_id=lead.employee_code
        WHERE lead.user_id=$1 AND (member.user_id= $2 OR LOWER(member.full_name)=LOWER($3)) LIMIT 1`,
      [req.user.id, existing.ownerUserId, existing.assignedEmployee || '']);
      if (!assignedToTeam.rowCount) return res.status(403).json({ success: false, message: 'Team leads can update only their assigned team tasks.' });
    }
    let body = req.body || {};
    if (req.user.role === 'team_lead') {
      const submittedHistory = body.reviewHistory;
      body = {
        status: body.status,
        progress: body.progress,
        assignedEmployee: body.assignedEmployee,
        deliverables: body.deliverables,
        attachments: body.attachments,
        timeline: body.timeline,
      };
      if (body.status === 'Submitted' && !['in_progress', 'changes_requested'].includes(existing.status)) {
        return res.status(409).json({ success: false, message: 'This task is not open for submission.' });
      }
      if (submittedHistory !== undefined) {
        const currentHistory = Array.isArray(existing.reviewHistory) ? existing.reviewHistory : [];
        if (!Array.isArray(submittedHistory) || submittedHistory.length !== currentHistory.length + 1 ||
            JSON.stringify(submittedHistory.slice(0, -1)) !== JSON.stringify(currentHistory)) {
          return res.status(400).json({ success: false, message: 'A task review must append one decision to the existing review history.' });
        }
        const requestedDecision = submittedHistory[submittedHistory.length - 1] || {};
        const decision = String(requestedDecision.decision || '').trim();
        const note = String(requestedDecision.note || '').trim();
        const allowedDecisions = new Set(['In Internal Review', 'Approved Internally', 'Changes Requested']);
        if (!allowedDecisions.has(decision) || (decision === 'Changes Requested' && note.length < 10)) {
          return res.status(400).json({ success: false, message: 'Choose a valid review decision and provide meaningful feedback when requesting changes.' });
        }
        if ((decision === 'Changes Requested' && STATUS_TO_DB[body.status] !== 'changes_requested') ||
            (decision === 'Approved Internally' && !['completed', 'client_review'].includes(STATUS_TO_DB[body.status])) ||
            (decision === 'In Internal Review' && STATUS_TO_DB[body.status] !== 'internal_review')) {
          return res.status(400).json({ success: false, message: 'Review decision does not match the requested task status.' });
        }
        const reviewedAt = new Date().toISOString();
        body.reviewHistory = [...currentHistory, {
          id: crypto.randomUUID(),
          version: requestedDecision.version || '',
          reviewer: `${req.user.username || 'Team Lead'} (Team Lead)`,
          decision,
          note: note || `Moved to ${body.status}.`,
          timestamp: reviewedAt,
        }];
        body.timeline = [
          ...(Array.isArray(existing.timeline) ? existing.timeline : []),
          { id: crypto.randomUUID(), text: note || `${req.user.username || 'Team Lead'} moved task to ${body.status}.`, timestamp: reviewedAt },
        ];
      } else if (['Completed', 'Changes Requested', 'Client Review'].includes(String(body.status || ''))) {
        return res.status(400).json({ success: false, message: 'A review decision is required for this task status.' });
      }
    }
    if (req.user.role === 'employee') {
      const ownsPersonal = existing.isPersonal && String(existing.ownerUserId || '') === String(req.user.id);
      if (ownsPersonal) {
        body = {
          title: body.title,
          description: body.description,
          priority: body.priority,
          startDate: body.startDate,
          dueDate: body.dueDate,
          category: body.category,
          status: body.status,
          progress: body.progress,
          attachments: body.attachments,
          deliverables: body.deliverables,
          reviewHistory: body.reviewHistory,
          timeline: body.timeline,
        };
      } else {
        const ownsTask = existing.employeeId
          ? { rowCount: String(existing.employeeId) === String(req.user.id) ? 1 : 0 }
          : await pool.query('SELECT 1 FROM employees WHERE user_id=$1 AND LOWER(full_name)=LOWER($2) LIMIT 1', [req.user.id, existing.assignedEmployee]);
        if (!ownsTask.rowCount) return res.status(403).json({ success: false, message: 'Employees can update only tasks assigned to them.' });
        body = { status: body.status, progress: body.progress, attachments: body.attachments, deliverables: body.deliverables, timeline: body.timeline };
      }
      if (body.status === 'Submitted' && !['in_progress', 'changes_requested'].includes(existing.status)) {
        return res.status(409).json({ success: false, message: 'This task has already been submitted or is not open for submission.' });
      }
    }

    const today = getTaskToday();
    for (const field of ['startDate', 'dueDate']) {
      if (body[field] === undefined || body[field] === null || body[field] === '') continue;
      if (!isValidDateOnly(String(body[field]))) {
        return res.status(400).json({ success: false, message: `${field === 'startDate' ? 'Start' : 'Due'} date must use YYYY-MM-DD format.` });
      }
      const unchangedExistingStartDate = field === 'startDate' &&
        String(body[field]).slice(0, 10) === toIsoDateOnly(existing.startDate);
      if (unchangedExistingStartDate) continue;
      if (String(body[field]) < today) {
        return res.status(400).json({ success: false, message: taskDateValidationMessage });
      }
    }
    const effectiveStartDate = body.startDate !== undefined ? body.startDate : toIsoDateOnly(existing.startDate);
    const effectiveDueDate = body.dueDate !== undefined && body.dueDate ? body.dueDate : toIsoDateOnly(existing.dueDate);
    const assignmentChanged = body.assignedEmployee !== undefined &&
      String(body.assignedEmployee || '') !== String(existing.assignedEmployee || '');
    if (assignmentChanged && effectiveDueDate && effectiveDueDate < today) {
      return res.status(400).json({ success: false, message: 'A task with a past due date cannot be assigned. Update the deadline to today or later first.' });
    }
    if (effectiveStartDate && effectiveDueDate && effectiveDueDate < effectiveStartDate) {
      return res.status(400).json({ success: false, message: 'Due date must be on or after start date.' });
    }

    const nextTitle =
      body.title !== undefined ? String(body.title).trim() : existing.title;
    const nextDescription =
      body.description !== undefined
        ? body.description
          ? String(body.description).trim()
          : null
        : existing.description;
    const nextDepartment =
      body.department !== undefined
        ? String(body.department).trim()
        : existing.department;

    const nextClientCode =
      body.clientId !== undefined
        ? body.clientId
          ? String(body.clientId)
          : null
        : existing.clientCode;
    const nextClientId =
      body.clientId !== undefined
        ? body.clientId
          ? (await resolveOptionalUuid('clients', body.clientId)) || existing.clientId
          : null
        : existing.clientId;
    const nextClientName =
      body.clientName !== undefined
        ? body.clientName
          ? String(body.clientName)
          : null
        : existing.clientName;

    const nextProjectCode =
      body.projectId !== undefined
        ? body.projectId
          ? String(body.projectId)
          : null
        : existing.projectCode;
    const nextProjectId =
      body.projectId !== undefined
        ? await resolveOptionalUuid('projects', body.projectId)
        : existing.projectId;
    const nextProjectName =
      body.projectName !== undefined
        ? body.projectName
          ? String(body.projectName)
          : null
        : existing.projectName;

    const nextTeamLeadCode =
      body.teamLeadId !== undefined
        ? body.teamLeadId
          ? String(body.teamLeadId)
          : null
        : existing.teamLeadCode;
    const nextTeamLeadName =
      body.teamLeadName !== undefined
        ? body.teamLeadName
          ? String(body.teamLeadName)
          : null
        : existing.teamLeadName;
    const nextTeamLeadId =
      body.teamLeadId !== undefined || body.teamLeadName !== undefined
        ? await resolveTeamLeadUserId(
            nextTeamLeadCode,
            nextTeamLeadName,
            existing.teamLeadId,
          )
        : existing.teamLeadId;

    const nextAssignedEmployee =
      body.assignedEmployee !== undefined
        ? body.assignedEmployee
          ? String(body.assignedEmployee)
          : null
        : existing.assignedEmployee;

    if (req.user?.role === 'team_lead' && nextAssignedEmployee) {
      const member = await pool.query(`SELECT 1 FROM employees lead JOIN employees member
        ON member.team_id=lead.team_id OR member.reporting_manager_id=lead.employee_code
        WHERE lead.user_id=$1 AND (LOWER(member.full_name)=LOWER($2) OR member.employee_code=$2) LIMIT 1`, [req.user.id, String(nextAssignedEmployee).trim()]);
      if (!member.rowCount) return res.status(403).json({ success: false, message: 'Team leads can assign tasks only to their assigned employees.' });
    }

    const nextPriority =
      body.priority !== undefined
        ? PRIORITY_TO_DB[body.priority] || existing.priority
        : existing.priority;
    const nextStatus =
      body.status !== undefined
        ? STATUS_TO_DB[body.status] || existing.status
        : existing.status;

    const nextStartDate =
      body.startDate !== undefined
        ? body.startDate
          ? new Date(body.startDate)
          : null
        : existing.startDate;
    const nextDueDate =
      body.dueDate !== undefined && body.dueDate
        ? new Date(body.dueDate)
        : existing.dueDate;

    const nextClientApprovalRequired =
      body.clientApprovalRequired !== undefined
        ? Boolean(body.clientApprovalRequired)
        : existing.clientApprovalRequired;
    const nextClientChangesRequested =
      body.clientChangesRequested !== undefined
        ? Boolean(body.clientChangesRequested)
        : existing.clientChangesRequested;

    const nextAttachments =
      body.attachments !== undefined
        ? body.attachments
        : existing.attachments || [];
    const nextDeliverables =
      body.deliverables !== undefined
        ? body.deliverables
        : existing.deliverables || [];
    const nextReviewHistory =
      body.reviewHistory !== undefined
        ? body.reviewHistory
        : existing.reviewHistory || [];
    const nextTimeline =
      body.timeline !== undefined ? body.timeline : existing.timeline || [];
    const nextCategory =
      body.category !== undefined
        ? body.category
          ? String(body.category).trim()
          : null
        : existing.category;
    const nextProgress =
      body.progress !== undefined && Number.isFinite(Number(body.progress))
        ? Math.min(100, Math.max(0, Number(body.progress)))
        : existing.progress || 0;

    const updatedRes = await pool.query(
      `UPDATE tasks
       SET title = $1,
           description = $2,
           department = $3,
           "clientId" = $4,
           "clientCode" = $5,
           "clientName" = $6,
           "projectId" = $7,
           "projectCode" = $8,
           "projectName" = $9,
           "teamLeadId" = $10,
           "teamLeadCode" = $11,
           "teamLeadName" = $12,
           "assignedEmployee" = $13,
           "employeeId" = (SELECT employee.user_id FROM employees employee
             WHERE employee.employee_code = $13 OR LOWER(employee.full_name) = LOWER($13)
             ORDER BY CASE WHEN employee.employee_code = $13 THEN 0 ELSE 1 END LIMIT 1),
           priority = $14,
           status = $15,
           "startDate" = $16,
           "dueDate" = $17,
           "clientApprovalRequired" = $18,
           "clientChangesRequested" = $19,
           attachments = $20::jsonb,
           deliverables = $21::jsonb,
           "reviewHistory" = $22::jsonb,
           timeline = $23::jsonb,
           "category" = $24,
           "progress" = $25,
           "updatedAt" = NOW()
       WHERE id = $26
         AND ($27::boolean = FALSE OR status IN ('in_progress', 'changes_requested'))
       RETURNING *`,
      [
        nextTitle,
        nextDescription,
        nextDepartment,
        nextClientId,
        nextClientCode,
        nextClientName,
        nextProjectId,
        nextProjectCode,
        nextProjectName,
        nextTeamLeadId,
        nextTeamLeadCode,
        nextTeamLeadName,
        nextAssignedEmployee,
        nextPriority,
        nextStatus,
        nextStartDate,
        nextDueDate,
        nextClientApprovalRequired,
        nextClientChangesRequested,
        JSON.stringify(nextAttachments),
        JSON.stringify(nextDeliverables),
        JSON.stringify(nextReviewHistory),
        JSON.stringify(nextTimeline),
        nextCategory,
        nextProgress,
        existing.id,
        ['employee', 'team_lead'].includes(req.user?.role) && body.status === 'Submitted',
      ],
    );

    if (!updatedRes.rowCount) {
      return res.status(409).json({ success: false, message: 'This task has already been submitted or is no longer open for submission.' });
    }

    const updatedTask = mapTaskRow(updatedRes.rows[0]);

    // Dynamic performance scoring for task submissions & completions
    if (updatedTask.assignedEmployee) {
      const empRes = await pool.query(
        `SELECT employee_code, user_id FROM employees WHERE LOWER(full_name) = LOWER($1) LIMIT 1`,
        [updatedTask.assignedEmployee],
      );
      const emp = empRes.rows[0];
      if (emp?.employee_code) {
        const prevDelivCount = Array.isArray(existing.deliverables) ? existing.deliverables.length : 0;
        const nextDelivCount = updatedTask.deliverables.length;
        if (nextDelivCount > prevDelivCount) {
          await awardPerformancePoints({
            employeeCode: emp.employee_code,
            userId: emp.user_id,
            category: 'work_submission',
            eventKey: `work_submission:${updatedTask.id}:v${nextDelivCount}`,
            description: `Submitted work for ${updatedTask.id} (${updatedTask.title})`,
          }).catch(() => {});
        }
        if (existing.status !== 'completed' && updatedTask.status === 'Completed') {
          const todayStr = getOrgToday();
          const onTime = !updatedTask.dueDate || todayStr <= updatedTask.dueDate;
          const pts = SCORE_WEIGHTS.task_completion + (onTime ? SCORE_WEIGHTS.on_time_bonus : 0);
          await awardPerformancePoints({
            employeeCode: emp.employee_code,
            userId: emp.user_id,
            category: 'task_completion',
            points: pts,
            eventKey: `task_completion:${updatedTask.id}`,
            description: `Completed ${updatedTask.id}${onTime ? ' on time' : ''}`,
          }).catch(() => {});
        }
      }
    }

    if (!updatedTask.isPersonal) {
      recordActivity(req, {
        module: 'Tasks', action: 'task_updated', entityId: updatedTask.id,
        description: `Updated task ${updatedTask.title}.`,
        oldValue: { title: existing.title, status: STATUS_TO_UI[existing.status] || existing.status, priority: PRIORITY_TO_UI[existing.priority] || existing.priority, projectId: existing.projectId || existing.projectCode, clientId: existing.clientId || existing.clientCode, dueDate: toIsoDateOnly(existing.dueDate) },
        newValue: { title: updatedTask.title, status: updatedTask.status, priority: updatedTask.priority, projectId: updatedTask.projectId, clientId: updatedTask.clientId, dueDate: updatedTask.dueDate },
      });
      if (updatedTask.projectId) recordActivity(req, {
        module: 'Projects', action: 'project_task_updated', entityId: updatedTask.projectId,
        description: `Updated task ${updatedTask.id} in project ${updatedTask.projectName || updatedTask.projectId}.`,
        oldValue: { taskId: updatedTask.id, title: existing.title, status: STATUS_TO_UI[existing.status] || existing.status },
        newValue: { taskId: updatedTask.id, title: updatedTask.title, status: updatedTask.status },
      });
      const notificationType = updatedTask.status === 'Submitted'
        ? 'task_submission_received'
        : updatedTask.status === 'Changes Requested'
          ? 'review_rejected'
          : ['Completed', 'Client Review'].includes(updatedTask.status) && existing.status === 'internal_review'
            ? 'review_approved'
            : 'task_updated';
      const notificationTitle = notificationType === 'task_submission_received'
        ? 'Task submission received'
        : notificationType === 'review_rejected'
          ? 'Task review requested changes'
          : notificationType === 'review_approved' ? 'Task review approved' : 'Task updated';
      notifyTaskRecipients(updatedTask, {
        type: notificationType, title: notificationTitle,
        body: `${updatedTask.title} is now ${updatedTask.status}.`,
        module: updatedTask.projectId ? 'Projects' : 'Tasks', entityId: updatedTask.id, targetRoute: 'tasks', excludeUserId: req.user?.id,
        dedupeKey: `task:${updatedTask.id}:updated:${new Date(updatedTask.updatedAt).getTime()}`,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Task updated successfully.',
      task: updatedTask,
    });

    const taskEventType =
      existing.status !== updatedRes.rows[0].status
        ? updatedTask.status === 'Completed'
          ? SOCKET_EVENTS.TASK_APPROVED
          : updatedTask.status === 'Changes Requested'
            ? SOCKET_EVENTS.TASK_REJECTED
            : SOCKET_EVENTS.TASK_STATUS_CHANGED
        : SOCKET_EVENTS.TASK_UPDATED;

    emitDomainEvent({
      eventType: taskEventType,
      entityId: updatedTask.id,
      actorUserId: req.user?.id,
      rooms: [
        'org:management',
        'role:team_lead',
        'role:employee',
        ...(updatedTask.teamId ? [`team:${updatedTask.teamId}`] : []),
        ...(updatedTask.clientId ? [`client:${updatedTask.clientId}`] : []),
      ],
      scope: { teamId: updatedTask.teamId, department: updatedTask.department, clientId: updatedTask.clientId },
      summary: { id: updatedTask.id, title: updatedTask.title, status: updatedTask.status },
    });

    if (existing.status !== 'completed' && updatedTask.status === 'Completed') {
      emitDomainEvent({
        eventType: SOCKET_EVENTS.PERFORMANCE_UPDATED,
        entityId: updatedTask.id,
        actorUserId: req.user?.id,
        rooms: ['org:authenticated'],
        summary: { reason: 'task_completion' },
      });
    }
  } catch (error) {
    console.error('Update task error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update task.',
    });
  }
};

export const submitClientTaskReview = async (req, res) => {
  if (req.user?.role !== 'client') return res.status(403).json({ success: false, message: 'Client access is required.' });
  const decision = String(req.body?.decision || '');
  const note = String(req.body?.note || '').trim();
  if (!['approve', 'changes', 'reject'].includes(decision)) return res.status(400).json({ success: false, message: 'Choose approve, request changes, or reject.' });
  if (decision !== 'approve' && note.length < 10) return res.status(400).json({ success: false, message: 'Provide at least 10 characters of feedback when requesting changes or rejecting.' });
  try {
    await ensureTaskExtraColumns();
    const lookup = String(req.params.id || '').trim();
    const scope = getTaskScope(req.user);
    const result = await pool.query(`SELECT task.* FROM tasks task WHERE (task.id::text=$${scope.params.length + 1} OR task."taskId"=$${scope.params.length + 1}) AND ${scope.clause} LIMIT 1`, [...scope.params, lookup]);
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Deliverable not found.' });
    const existing = result.rows[0];
    if (existing.status !== 'client_review' || !existing.clientApprovalRequired) return res.status(409).json({ success: false, message: 'This deliverable is not awaiting client approval.' });
    const nextStatus = decision === 'approve' ? 'completed' : 'changes_requested';
    const timestamp = new Date().toISOString();
    const history = Array.isArray(existing.reviewHistory) ? existing.reviewHistory : [];
    const decisionLabel = decision === 'approve' ? 'Approved' : decision === 'reject' ? 'Rejected' : 'Changes Requested';
    const updated = await pool.query(`UPDATE tasks SET status=$2, progress=$3, "clientChangesRequested"=$4,
      "reviewHistory"=$5::jsonb, timeline=$6::jsonb, "updatedAt"=NOW()
      WHERE id=$1 RETURNING *`, [existing.id, nextStatus, decision === 'approve' ? 100 : 65, decision !== 'approve',
      JSON.stringify([...history, { id: crypto.randomUUID(), version: `v${history.length + 1}`, reviewer: `${req.user.username || 'Client'} (Client)`, decision: decisionLabel, note: note || `Approved by ${req.user.username || 'Client'}.`, timestamp }]),
      JSON.stringify([...(Array.isArray(existing.timeline) ? existing.timeline : []), { id: crypto.randomUUID(), text: decision === 'approve' ? `${req.user.username || 'Client'} approved deliverable (${existing.taskId}); task marked Completed.` : `${req.user.username || 'Client'} ${decision === 'reject' ? 'rejected' : 'requested changes for'} ${existing.taskId}: ${note}`, timestamp }])]);
    const task = mapClientTaskRow(updated.rows[0]);
    recordActivity(req, { module: 'Client Reviews', action: 'client_task_reviewed', entityId: task.id, description: `${req.user.username || 'Client'} marked ${task.id} as ${decisionLabel}.`, oldValue: { status: 'Client Review' }, newValue: { status: task.status, note } });
    notifyTaskRecipients(task, { type: decision === 'approve' ? 'client_approved' : decision === 'reject' ? 'client_rejected' : 'client_changes_requested', title: `Client ${decisionLabel}: ${task.id}`, body: note || `${task.title} was approved by the client.`, module: 'Reviews & Notes', entityId: task.id, targetRoute: 'reviews-reports', excludeUserId: req.user.id, dedupeKey: `client-review:${task.id}:${timestamp}` });
    return res.json({ success: true, task });
  } catch (error) {
    console.error('Client task review error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save client feedback.' });
  }
};

// DELETE: Delete task
export const deleteTask = async (req, res) => {
  try {
    await ensureTaskExtraColumns();
    const lookup = String(req.params.id || '').trim();
    const existingRes = await pool.query(
      `SELECT * FROM tasks WHERE id::text = $1 OR "taskId" = $1 LIMIT 1`, [lookup],
    );
    if (!existingRes.rowCount) {
      return res.status(404).json({ success: false, message: 'Task not found.' });
    }
    const existingRow = existingRes.rows[0];
    const isPersonalOwner = existingRow.isPersonal && String(existingRow.ownerUserId || '') === String(req.user?.id);
    if (!isPersonalOwner && !['super_admin', 'admin', 'team_lead'].includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: 'Only administrators and team leads can delete organization tasks.' });
    }
    const existing = mapTaskRow(existingRow);
    if (!isPersonalOwner && req.user.role === 'team_lead' && String(existingRow.teamLeadId || '') !== String(req.user.id)) return res.status(403).json({ success: false, message: 'Team leads can delete only their assigned team tasks.' });
    const result = await pool.query(
      `DELETE FROM tasks WHERE id::text = $1 OR "taskId" = $1 RETURNING "taskId"`,
      [lookup],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Task not found.',
      });
    }

    recordActivity(req, {
      module: 'Tasks', action: 'task_deleted', entityId: result.rows[0].taskId,
      description: `Deleted task ${existing.title}.`,
      oldValue: { title: existing.title, status: existing.status, projectId: existing.projectId, clientId: existing.clientId },
    });
    if (existing.projectId) recordActivity(req, {
      module: 'Projects', action: 'project_task_deleted', entityId: existing.projectId,
      description: `Deleted task ${existing.id} from project ${existing.projectName || existing.projectId}.`,
      oldValue: { taskId: existing.id, title: existing.title, status: existing.status },
    });
    notifyTaskRecipients(existing, {
      type: 'task_deleted', title: 'Task removed', body: `${existing.title} was removed from your task list.`,
      module: existing.projectId ? 'Projects' : 'Tasks', entityId: existing.id, targetRoute: 'tasks', excludeUserId: req.user?.id,
      dedupeKey: `task:${existing.id}:deleted:${Date.now()}`,
    });

    res.status(200).json({
      success: true,
      message: `${result.rows[0].taskId} deleted.`,
    });

    emitDomainEvent({
      eventType: SOCKET_EVENTS.TASK_DELETED,
      entityId: result.rows[0].taskId,
      actorUserId: req.user?.id,
      rooms: ['org:management', 'role:team_lead', 'role:employee'],
      summary: { id: result.rows[0].taskId },
    });
  } catch (error) {
    console.error('Delete task error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete task.',
    });
  }
};
