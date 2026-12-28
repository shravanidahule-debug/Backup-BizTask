import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import 'dotenv/config';
import { recordActivity } from '../services/activityLogService.js';
import { notifyAdmins, notifyEmployeeCode, notifyUsersByEmail } from '../services/notificationService.js';
import pool from '../config/postgres.js';
import { addDaysToDateStr, formatPgDate, getOrgToday } from '../utils/orgDateTime.js';
let initialized;
const initializeTable = () => (initialized ||= pool.query(`
  CREATE TABLE IF NOT EXISTS daily_report_reviews (
    report_id TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL,
    report_date DATE NOT NULL,
    reviewer_id UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewer_name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS daily_report_reviews_date_idx ON daily_report_reviews (report_date);
`));

const mapRow = (row) => ({
  reportId: row.report_id,
  employeeId: row.employee_id,
  reportDate: formatPgDate(row.report_date),
  reviewerId: row.reviewer_id,
  reviewerName: row.reviewer_name,
  note: row.note,
  reviewedAt: row.reviewed_at,
});

const canReview = (role) => ['super_admin', 'admin', 'team_lead'].includes(role);

export const listDailyReportReviews = async (req, res) => {
  if (!canReview(req.user?.role)) return res.status(403).json({ success: false, message: 'Only administrators and team leads can view daily report reviews.' });
  try {
    await initializeTable();
    const result = req.user.role === 'team_lead'
      ? await pool.query(`
          SELECT review.* FROM daily_report_reviews review
          JOIN employees target ON target.employee_code=review.employee_id
          JOIN employees reviewer ON reviewer.user_id=$1
          WHERE target.team_id=reviewer.team_id OR target.reporting_manager_id=reviewer.employee_code
          ORDER BY review.report_date DESC, review.reviewed_at DESC
        `, [req.user.id])
      : await pool.query('SELECT * FROM daily_report_reviews ORDER BY report_date DESC, reviewed_at DESC');
    return res.json({ success: true, reviews: result.rows.map(mapRow) });
  } catch (error) {
    console.error('List daily report reviews error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load daily report reviews.' });
  }
};

export const saveDailyReportReview = async (req, res) => {
  if (!canReview(req.user?.role)) return res.status(403).json({ success: false, message: 'Only administrators and team leads can review daily reports.' });
  const reportId = String(req.params.reportId || '').trim();
  const employeeId = String(req.body?.employeeId || '').trim();
  const reportDate = String(req.body?.reportDate || '').trim();
  const reviewerName = String(req.body?.reviewerName || '').trim();
  const note = String(req.body?.note || '').trim();
  if (!reportId || !employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(reportDate) || !reviewerName || !note) {
    return res.status(400).json({ success: false, message: 'Report, employee, date, reviewer, and review note are required.' });
  }
  try {
    await initializeTable();
    const effectiveReviewerName = req.user.role === 'team_lead' ? (req.user.username || 'Team Lead') : reviewerName;
    if (req.user.role === 'team_lead') {
      const authorized = await pool.query(`
        SELECT report.report_date FROM daily_work_reports report
        JOIN employees target ON target.employee_code=report.employee_code
        JOIN employees reviewer ON reviewer.user_id=$1
        WHERE report.report_id=$2 AND report.employee_code=$3
          AND (target.team_id=reviewer.team_id OR target.reporting_manager_id=reviewer.employee_code)
      `, [req.user.id, reportId, employeeId]);
      if (!authorized.rowCount) return res.status(403).json({ success: false, message: 'Team leads can review only submitted reports from their assigned team.' });
      const savedReportDate = authorized.rows[0].report_date instanceof Date
        ? authorized.rows[0].report_date.toISOString().slice(0, 10)
        : String(authorized.rows[0].report_date).slice(0, 10);
      if (savedReportDate !== reportDate) return res.status(400).json({ success: false, message: 'Report date does not match the saved submission.' });
    }
    const previous = await pool.query('SELECT employee_id, report_date, reviewer_name, note FROM daily_report_reviews WHERE report_id=$1', [reportId]);
    const result = await pool.query(`
      INSERT INTO daily_report_reviews (report_id, employee_id, report_date, reviewer_id, reviewer_name, note)
      VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (report_id) DO UPDATE SET employee_id=EXCLUDED.employee_id, report_date=EXCLUDED.report_date,
        reviewer_id=EXCLUDED.reviewer_id, reviewer_name=EXCLUDED.reviewer_name, note=EXCLUDED.note,
        reviewed_at=NOW(), updated_at=NOW()
      RETURNING *
    `, [reportId, employeeId, reportDate, req.user?.id || null, effectiveReviewerName, note]);
    recordActivity(req, {
      module: 'Reviews', action: previous.rowCount ? 'daily_report_review_updated' : 'daily_report_review_created', entityId: reportId,
      description: `${previous.rowCount ? 'Updated' : 'Added'} a daily report review for ${employeeId}.`,
      oldValue: previous.rows[0] || null,
      newValue: { employeeId, reportDate, reviewerName: effectiveReviewerName, note },
    });
    notifyEmployeeCode(employeeId, { type: 'review_completed', title: 'Daily report reviewed', body: `Your daily report for ${reportDate} was reviewed.`, module: 'Reviews', entityId: reportId, targetRoute: 'reviews-reports', excludeUserId: req.user?.id, dedupeKey: `review:${reportId}:${result.rows[0].updated_at}` });
    return res.json({ success: true, review: mapRow(result.rows[0]) });
  } catch (error) {
    console.error('Save daily report review error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save daily report review.' });
  }
};

const EXPORT_CATEGORIES = new Set(['task-reviews', 'daily-reports', 'client-feedback']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const fetchExportRows = async (category, filters, user) => {
  const { startDate, endDate, department, teamId, employeeId } = filters;
  const taskFilters = [`COALESCE(t."dueDate"::date, t."startDate"::date) BETWEEN $1::date AND $2::date`];
  const params = [startDate, endDate];
  if (department && department !== 'all') { params.push(department); taskFilters.push(`t.department = $${params.length}`); }
  if (teamId && teamId !== 'all') { params.push(teamId); taskFilters.push(`(t."teamId"::text = $${params.length} OR EXISTS (SELECT 1 FROM employees filter_employee WHERE filter_employee.team_id=$${params.length} AND filter_employee.full_name=t."assignedEmployee"))`); }
  if (employeeId && employeeId !== 'all') { params.push(employeeId); taskFilters.push(`(t."assignedEmployee" = $${params.length} OR EXISTS (SELECT 1 FROM employees filter_employee WHERE filter_employee.employee_code=$${params.length} AND filter_employee.full_name=t."assignedEmployee"))`); }
  if (user.role === 'team_lead') {
    params.push(user.id);
    taskFilters.push(`EXISTS (SELECT 1 FROM employees reviewer JOIN employees target ON target.reporting_manager_id=reviewer.employee_code WHERE reviewer.user_id=$${params.length} AND target.full_name=t."assignedEmployee")`);
  }

  if (category === 'daily-reports') {
    const reviewParams = [startDate, endDate];
    let scope = '';
    if (user.role === 'team_lead') {
      reviewParams.push(user.id);
      scope = ` AND EXISTS (SELECT 1 FROM employees reviewer JOIN employees target ON target.reporting_manager_id=reviewer.employee_code WHERE reviewer.user_id=$3 AND target.employee_code=review.employee_id)`;
    }
    if (employeeId && employeeId !== 'all') { reviewParams.push(employeeId); scope += ` AND review.employee_id=$${reviewParams.length}`; }
    const result = await pool.query(`SELECT review.report_id, review.employee_id, review.report_date, review.reviewer_name, review.note, review.reviewed_at FROM daily_report_reviews review WHERE review.report_date BETWEEN $1::date AND $2::date${scope} ORDER BY review.report_date DESC`, reviewParams);
    return { headers: ['Report ID', 'Employee ID', 'Report Date', 'Reviewer', 'Review Note', 'Reviewed At'], rows: result.rows.map((row) => [row.report_id, row.employee_id, row.report_date, row.reviewer_name, row.note, row.reviewed_at]) };
  }

  const selection = category === 'client-feedback'
    ? `t."taskId" AS task_id, t."clientName" AS client, t."projectName" AS project, t.title, t.status, t."reviewHistory" AS review_history, t."dueDate" AS report_date`
    : `t."taskId" AS task_id, t.title, t.department, t."assignedEmployee" AS employee, t."clientName" AS client, t."projectName" AS project, t.status, t."reviewHistory" AS review_history, t."dueDate" AS report_date`;
  const result = await pool.query(`SELECT ${selection} FROM tasks t WHERE ${taskFilters.join(' AND ')} ORDER BY t."dueDate" DESC`, params);
  if (category === 'client-feedback') {
    const rows = result.rows.flatMap((task) => {
      const history = Array.isArray(task.review_history) ? task.review_history : [];
      const feedback = history.filter((entry) => entry?.decision || entry?.note);
      return (feedback.length ? feedback : (['client_review', 'completed', 'changes_requested'].includes(String(task.status).toLowerCase()) ? [{ decision: task.status, note: '' }] : []))
        .map((entry) => [task.task_id, task.client || '', task.project || '', task.title, entry.decision || task.status, entry.reviewer || '', entry.timestamp || task.report_date, entry.note || '']);
    });
    return { headers: ['Task ID', 'Client', 'Project', 'Deliverable', 'Outcome', 'Reviewer', 'Date', 'Feedback'], rows };
  }
  return { headers: ['Task ID', 'Title', 'Department', 'Employee', 'Client', 'Project', 'Status', 'Review History', 'Due Date'], rows: result.rows.map((task) => [task.task_id, task.title, task.department, task.employee, task.client, task.project, task.status, JSON.stringify(task.review_history || []), task.report_date]) };
};

const parseReviewDate = (value) => {
  if (!value) return null;
  const parsed = new Date(String(value).replace(/[\u00b7\u2022]/g, ' '));
  if (Number.isNaN(parsed.getTime())) return null;
  const date = parsed.toISOString().slice(0, 10);
  const displayDate = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC',
  }).format(parsed);
  const displayTime = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'UTC',
  }).format(parsed);
  return { date, display: `${displayDate} · ${displayTime}` };
};

const fetchTaskReviewRows = async (filters, user) => {
  const { startDate, endDate, department, teamId, employeeId, viewDepartment, viewEmployeeId, viewClientId } = filters;
  const clauses = ['COALESCE(t."isPersonal", FALSE) = FALSE'];
  const params = [];
  const add = (value, makeClause) => {
    params.push(value);
    clauses.push(makeClause(`$${params.length}`));
  };
  if (department && department !== 'all') add(department, (p) => `t.department = ${p}`);
  if (teamId && teamId !== 'all') {
    add(teamId, (p) => `(t."teamId"::text = ${p} OR EXISTS (SELECT 1 FROM employees filter_employee WHERE filter_employee.team_id=${p} AND filter_employee.full_name=t."assignedEmployee"))`);
  }
  if (employeeId && employeeId !== 'all') {
    add(employeeId, (p) => `(t."assignedEmployee" = ${p} OR EXISTS (SELECT 1 FROM employees filter_employee WHERE filter_employee.employee_code=${p} AND filter_employee.full_name=t."assignedEmployee"))`);
  }
  if (viewDepartment && viewDepartment !== 'all') add(viewDepartment, (p) => `t.department = ${p}`);
  if (viewEmployeeId && viewEmployeeId !== 'all') {
    add(viewEmployeeId, (p) => `(t."assignedEmployee" = ${p} OR EXISTS (SELECT 1 FROM employees filter_employee WHERE filter_employee.employee_code=${p} AND filter_employee.full_name=t."assignedEmployee"))`);
  }
  if (viewClientId && viewClientId !== 'all') {
    add(viewClientId, (p) => `(t."clientCode" = ${p} OR t."clientId"::text = ${p} OR LOWER(t."clientName") = LOWER(${p}))`);
  }
  if (user.role === 'team_lead') {
    add(user.id, (p) => `EXISTS (SELECT 1 FROM employees reviewer JOIN employees target ON target.team_id=reviewer.team_id OR target.reporting_manager_id=reviewer.employee_code WHERE reviewer.user_id=${p} AND target.full_name=t."assignedEmployee")`);
  }

  const result = await pool.query(
    `SELECT t."taskId" AS task_id, t.title, t.department, t.status, t."clientName" AS client, t."clientCode" AS client_code,
            t."assignedEmployee" AS assignee, t."reviewHistory" AS review_history,
            t.deliverables, t."teamLeadName" AS reviewer_name, t."updatedAt" AS updated_at
     FROM tasks t WHERE ${clauses.join(' AND ')} ORDER BY t."updatedAt" DESC`,
    params,
  );
  const rows = result.rows.flatMap((task) => {
    const history = Array.isArray(task.review_history) ? task.review_history : [];
    const deliverables = Array.isArray(task.deliverables) ? task.deliverables : [];
    const latestDeliverable = deliverables.at(-1) || null;
    const latestSubmissionDate = parseReviewDate(latestDeliverable?.submittedAt || latestDeliverable?.date)?.date;
    const taskStatus = String(task.status || '').toLowerCase();
    const statusLabels = {
      submitted: 'Submitted',
      internal_review: 'Pending Internal Review',
      changes_requested: 'Changes Requested',
      client_review: 'Client Review',
      completed: 'Completed',
    };
    const makeRow = (entry, rawDate, decision, note, version) => {
      const reviewed = parseReviewDate(rawDate);
      if (!reviewed || reviewed.date < startDate || reviewed.date > endDate) return null;
      const today = getOrgToday();
      const activeFilterDate = latestSubmissionDate || reviewed.date;
      if (filters.viewDateRangeFilter === '7d' && activeFilterDate < addDaysToDateStr(today, -6)) return null;
      if (filters.viewDateRangeFilter === '30d' && activeFilterDate < addDaysToDateStr(today, -29)) return null;
      const row = {
        reviewedDate: reviewed.display,
        reviewDateSort: reviewed.date,
        taskId: task.task_id || '',
        title: task.title || '',
        client: task.client || task.client_code || '—',
        assignee: task.assignee || '—',
        version: version || entry?.version || entry?.versionLabel || '—',
        reviewer: entry?.reviewer || task.reviewer_name || '—',
        decision: decision || entry?.decision || statusLabels[taskStatus] || task.status || 'Submitted',
        note: note || entry?.note || '',
        status: taskStatus,
      };
      const requestedStatus = filters.viewStatus;
      if (requestedStatus && requestedStatus !== 'all' && (statusLabels[taskStatus] || task.status) !== requestedStatus) return null;
      const search = String(filters.viewSearch || '').trim().toLowerCase();
      if (search && ![row.reviewedDate, row.taskId, row.title, row.client, row.assignee, row.version, row.reviewer, row.decision, row.note, task.department]
        .some((value) => String(value || '').toLowerCase().includes(search))) return null;
      return row;
    };

    const taskRows = history.flatMap((entry) => {
      const rawDate = entry?.timestamp || entry?.reviewedAt || entry?.date;
      const row = makeRow(entry, rawDate, entry?.decision, entry?.note, entry?.version || entry?.versionLabel);
      return row ? [row] : [];
    });
    const lastDecision = String(history.at(-1)?.decision || '').toLowerCase();
    const needsPendingSubmission = ['submitted', 'internal_review', 'client_review'].includes(taskStatus) &&
      !(taskStatus === 'internal_review' && lastDecision === 'in internal review');
    if (needsPendingSubmission || (!history.length && latestDeliverable)) {
      const submitted = makeRow(
        latestDeliverable,
        latestDeliverable?.submittedAt || latestDeliverable?.date || task.updated_at,
        statusLabels[taskStatus] || 'Submitted',
        latestDeliverable?.submissionNotes || latestDeliverable?.completedWorkDescription || '',
        latestDeliverable?.version || `v${deliverables.length || 1}`,
      );
      if (submitted) taskRows.push(submitted);
    }
    return taskRows;
  });
  rows.sort((a, b) => b.reviewDateSort.localeCompare(a.reviewDateSort) || a.taskId.localeCompare(b.taskId));
  return rows;
};

const wrapPdfCell = (doc, value, width, fontSize = 7.5) => {
  doc.font('Helvetica').fontSize(fontSize);
  const lines = [];
  for (const paragraph of String(value ?? '').split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (doc.widthOfString(candidate) <= width) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      let part = '';
      for (const character of word) {
        if (part && doc.widthOfString(`${part}${character}`) > width) {
          lines.push(part);
          part = character;
        } else part += character;
      }
      line = part;
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [''];
};

const renderTaskReviewsPdf = (doc, rows, startDate, endDate) => {
  const counts = {
    total: rows.length,
    approved: rows.filter((row) => ['approved', 'approved internally', 'internally approved', 'completed'].includes(row.decision.toLowerCase())).length,
    changes: rows.filter((row) => row.decision.toLowerCase() === 'changes requested').length,
    rejected: rows.filter((row) => row.decision.toLowerCase() === 'rejected').length,
    pending: rows.filter((row) => ['submitted', 'pending internal review', 'in internal review', 'client review'].includes(row.decision.toLowerCase())).length,
  };
  const columns = [
    { label: 'Submission / Review Date', width: 80.5, key: 'reviewedDate' },
    { label: 'Task ID', width: 44.3, key: 'taskId' },
    { label: 'Title', width: 120.9, key: 'title' },
    { label: 'Client', width: 80.6, key: 'client' },
    { label: 'Assignee', width: 80.6, key: 'assignee' },
    { label: 'Version', width: 32, key: 'version' },
    { label: 'Reviewer', width: 104.8, key: 'reviewer' },
    { label: 'Decision', width: 72.6, key: 'decision' },
    { label: 'Note', width: 153.59, key: 'note' },
  ];
  const margin = 36;
  const pageBottom = 565;
  const lineHeight = 9.2;
  const padding = 4;
  const tableWidth = columns.reduce((sum, column) => sum + column.width, 0);
  let y = 0;

  const drawReportHeader = () => {
    doc.font('Helvetica-Bold').fontSize(15).fillColor('#292929').text('Task Reviews Report', margin, 36, { lineBreak: false });
    doc.font('Helvetica').fontSize(9).fillColor('#666662')
      .text(`BizLeap Technologies · ${startDate} to ${endDate}`, margin, 55, { lineBreak: false });
    const labels = [
      ['Total Reviews', counts.total],
      ['Approved', counts.approved],
      ['Changes Requested', counts.changes],
      ['Rejected', counts.rejected],
      ['Pending Reviews', counts.pending],
    ];
    const gap = 8;
    const cardWidth = (tableWidth - gap * (labels.length - 1)) / labels.length;
    const cardY = 68;
    labels.forEach(([label, count], index) => {
      const x = margin + index * (cardWidth + gap);
      doc.roundedRect(x, cardY, cardWidth, 23, 4).fill('#F8F8F6');
      doc.font('Helvetica').fontSize(7.5).fillColor('#666662').text(label, x + 8, cardY + 4, { width: cardWidth - 16, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#292929').text(String(count), x + cardWidth - 22, cardY + 3, { width: 14, align: 'right', lineBreak: false });
    });
    y = 98;
    drawTableHeader();
  };

  const drawTableHeader = () => {
    doc.save().fillColor('#292929').rect(margin, y, tableWidth, 18).fill().restore();
    let x = margin;
    columns.forEach((column) => {
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#FFFFFF')
        .text(column.label, x + 3, y + 5, { width: column.width - 6, height: 10, lineBreak: false, ellipsis: true });
      x += column.width;
    });
    y += 18;
  };

  drawReportHeader();
  rows.forEach((row, rowIndex) => {
    const cellLines = columns.map((column) => wrapPdfCell(doc, row[column.key], column.width - padding * 2));
    const totalLines = Math.max(1, ...cellLines.map((lines) => lines.length));
    let lineOffset = 0;
    while (lineOffset < totalLines) {
      let pageLines = Math.floor((pageBottom - y - padding * 2) / lineHeight);
      if (pageLines < 1) {
        doc.addPage({ size: 'A4', layout: 'landscape', margin });
        drawReportHeader();
        pageLines = Math.floor((pageBottom - y - padding * 2) / lineHeight);
      }
      const segmentLines = Math.min(pageLines, totalLines - lineOffset);
      const rowHeight = segmentLines * lineHeight + padding * 2;
      if (rowIndex % 2 === 1) doc.save().fillColor('#F8F8F6').rect(margin, y, tableWidth, rowHeight).fill().restore();
      let x = margin;
      columns.forEach((column, columnIndex) => {
        const visibleText = cellLines[columnIndex].slice(lineOffset, lineOffset + segmentLines).join('\n');
        doc.font('Helvetica').fontSize(7.5).fillColor('#292929')
          .text(visibleText, x + padding, y + padding, { width: column.width - padding * 2, lineGap: 0, paragraphGap: 0 });
        x += column.width;
      });
      y += rowHeight;
      lineOffset += segmentLines;
      if (lineOffset < totalLines) {
        doc.addPage({ size: 'A4', layout: 'landscape', margin });
        drawReportHeader();
      }
    }
  });
};

export const exportReviewReport = async (req, res) => {
  if (!canReview(req.user?.role)) return res.status(403).json({ success: false, message: 'Only administrators and team leads can export review reports.' });
  const { category, format, startDate, endDate, department, teamId, employeeId } = req.query;
  if (!EXPORT_CATEGORIES.has(category) || !['pdf', 'xlsx'].includes(format) || !DATE_RE.test(startDate || '') || !DATE_RE.test(endDate || '') || endDate < startDate) {
    return res.status(400).json({ success: false, message: 'Valid category, format, and date range are required.' });
  }
  try {
    await initializeTable();
    const taskReviewPdf = category === 'task-reviews' && format === 'pdf';
    const report = taskReviewPdf
      ? await fetchTaskReviewRows({ ...req.query, startDate, endDate, department, teamId, employeeId }, req.user)
      : await fetchExportRows(category, { startDate, endDate, department, teamId, employeeId }, req.user);
    if (taskReviewPdf && report.length === 0) {
      return res.status(404).json({ success: false, message: 'No task review records match the selected date range and filters.' });
    }
    const filename = `${category}-report-${startDate}-to-${endDate}.${format}`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    if (format === 'xlsx') {
      res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Report');
      sheet.addRow(report.headers);
      sheet.getRow(1).font = { bold: true };
      report.rows.forEach((row) => sheet.addRow(row.map((value) => value instanceof Date ? value : (value ?? ''))));
      sheet.columns = report.headers.map((header, index) => ({ header, key: String(index), width: Math.min(42, Math.max(14, header.length + 3)) }));
      await workbook.xlsx.write(res);
      return res.end();
    }
    res.type('application/pdf');
    const doc = new PDFDocument({ margin: 36, size: 'A4', layout: 'landscape' });
    doc.pipe(res);
    if (taskReviewPdf) {
      renderTaskReviewsPdf(doc, report, startDate, endDate);
      doc.end();
      return;
    }
    doc.fontSize(16).text(`${category.replaceAll('-', ' ')} report`, { continued: false });
    doc.moveDown(0.4).fontSize(9).text(`Date range: ${startDate} to ${endDate}  |  Records: ${report.rows.length}`);
    doc.moveDown();
    report.rows.forEach((row, index) => {
      if (doc.y > 510) doc.addPage();
      doc.fontSize(9).font('Helvetica-Bold').text(`${index + 1}. ${String(row[0] ?? '')}`);
      doc.font('Helvetica').fontSize(8).text(report.headers.slice(1).map((header, column) => `${header}: ${row[column + 1] instanceof Date ? row[column + 1].toISOString().slice(0, 10) : row[column + 1] ?? ''}`).join('  |  '), { width: 770 });
      doc.moveDown(0.6);
    });
    doc.end();
  } catch (error) {
    console.error('Export review report error:', error);
    if (!res.headersSent) return res.status(500).json({ success: false, message: 'Failed to generate report export.' });
    res.end();
  }
};

import crypto from 'node:crypto';

const mapFeedbackRow = (row) => ({
  id: row.id,
  clientId: row.client_id,
  clientName: row.client_name,
  projectId: row.project_id || '',
  projectName: row.project_name || '',
  taskId: row.task_id || '',
  rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
  comment: row.comment,
  submittedBy: row.submitted_by_name || '',
  submittedDate: formatPgDate(row.submitted_date),
  acknowledged: Boolean(row.acknowledged),
  acknowledgedBy: row.acknowledged_by_name || '',
  acknowledgedAt: row.acknowledged_at || null,
  internalNote: row.internal_note || '',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const listClientFeedback = async (req, res) => {
  const role = req.user?.role;
  if (!['super_admin', 'admin', 'team_lead', 'client'].includes(role)) {
    return res.status(403).json({ success: false, message: 'Not authorized to view client feedback.' });
  }
  try {
    if (role === 'client') {
      const clientRes = await pool.query(
        `SELECT record.id FROM client_management_records record
         JOIN users u ON LOWER(record.payload->>'email') = LOWER(u.email)
         WHERE u.id = $1 AND record.record_type = 'client' AND record.deleted = FALSE LIMIT 1`,
        [req.user.id],
      );
      if (!clientRes.rowCount) return res.json({ success: true, feedback: [] });
      const result = await pool.query(
        'SELECT * FROM client_feedback WHERE client_id = $1 ORDER BY created_at DESC',
        [clientRes.rows[0].id],
      );
      return res.json({ success: true, feedback: result.rows.map(mapFeedbackRow) });
    }

    if (role === 'team_lead') {
      const result = await pool.query(
        `SELECT DISTINCT fb.*
         FROM client_feedback fb
         JOIN client_management_records record ON record.id = fb.client_id AND record.record_type = 'client' AND record.deleted = FALSE
         WHERE record.payload->>'assignedTeamId' IN (SELECT team_id FROM employees WHERE user_id = $1 AND team_id IS NOT NULL)
            OR EXISTS (
              SELECT 1 FROM tasks t
              WHERE (t."teamLeadId" = $1 OR EXISTS (
                SELECT 1 FROM employees lead JOIN employees member ON member.team_id = lead.team_id
                WHERE lead.user_id = $1 AND LOWER(member.full_name) = LOWER(t."assignedEmployee")
              ))
              AND (t."clientCode" = fb.client_id OR t."clientId"::text = fb.client_id OR LOWER(t."clientName") = LOWER(fb.client_name))
            )
         ORDER BY fb.created_at DESC`,
        [req.user.id],
      );
      return res.json({ success: true, feedback: result.rows.map(mapFeedbackRow) });
    }

    const result = await pool.query('SELECT * FROM client_feedback ORDER BY created_at DESC');
    return res.json({ success: true, feedback: result.rows.map(mapFeedbackRow) });
  } catch (error) {
    console.error('List client feedback error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load client feedback.' });
  }
};

export const createClientFeedback = async (req, res) => {
  const role = req.user?.role;
  if (!['super_admin', 'admin', 'client'].includes(role)) {
    return res.status(403).json({ success: false, message: 'Not authorized to submit client feedback.' });
  }
  const body = req.body || {};
  const comment = String(body.comment || '').trim();
  const rating = body.rating !== undefined && body.rating !== null && body.rating !== '' ? Number(body.rating) : null;
  if (!comment || comment.length > 5000) {
    return res.status(400).json({ success: false, message: 'Feedback comment is required.' });
  }
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
    return res.status(400).json({ success: false, message: 'Rating must be between 1 and 5.' });
  }

  try {
    let clientId = String(body.clientId || '').trim();
    let clientName = String(body.clientName || '').trim();
    if (role === 'client') {
      const clientRes = await pool.query(
        `SELECT record.id, record.payload->>'companyName' AS company_name
         FROM client_management_records record
         JOIN users u ON LOWER(record.payload->>'email') = LOWER(u.email)
         WHERE u.id = $1 AND record.record_type = 'client' AND record.deleted = FALSE LIMIT 1`,
        [req.user.id],
      );
      if (!clientRes.rowCount) {
        return res.status(403).json({ success: false, message: 'No client account is linked to this user.' });
      }
      clientId = clientRes.rows[0].id;
      clientName = clientRes.rows[0].company_name || clientName;
    } else if (!clientId) {
      return res.status(400).json({ success: false, message: 'Client ID is required.' });
    }

    const id = `FB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const result = await pool.query(
      `INSERT INTO client_feedback (
        id, client_id, client_name, project_id, project_name, task_id,
        rating, comment, submitted_by, submitted_by_name, submitted_date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::date)
      RETURNING *`,
      [
        id,
        clientId,
        clientName,
        body.projectId ? String(body.projectId).trim() : null,
        String(body.projectName || '').trim(),
        body.taskId ? String(body.taskId).trim() : null,
        rating,
        comment,
        req.user.id,
        req.user.username || req.user.email || clientName,
        getOrgToday(),
      ],
    );
    notifyAdmins({
      type: 'client_feedback_submitted', title: `Client feedback received: ${clientName}`,
      body: comment, module: 'Client Reviews', entityId: id, targetRoute: 'reviews-reports',
      dedupeKey: `client-feedback:${id}:submitted`,
    }, req.user.id);
    return res.status(201).json({ success: true, feedback: mapFeedbackRow(result.rows[0]) });
  } catch (error) {
    console.error('Create client feedback error:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit client feedback.' });
  }
};

export const acknowledgeClientFeedback = async (req, res) => {
  if (!['super_admin', 'admin', 'team_lead'].includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Not authorized to acknowledge feedback.' });
  }
  try {
    const internalNote = String(req.body?.internalNote || '').trim();
    const reviewerName = req.user.username || req.user.email || 'Reviewer';
    const result = await pool.query(
      `UPDATE client_feedback
       SET acknowledged = TRUE,
           acknowledged_by = $1,
           acknowledged_by_name = $2,
           acknowledged_at = NOW(),
           internal_note = CASE WHEN $3 <> '' THEN $3 ELSE internal_note END,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [req.user.id, reviewerName, internalNote, req.params.id],
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Feedback record not found.' });
    const recipient = await pool.query(`SELECT payload->>'email' AS email FROM client_management_records
      WHERE id=$1 AND record_type='client' AND deleted=FALSE`, [result.rows[0].client_id]);
    notifyUsersByEmail([recipient.rows[0]?.email], {
      type: 'client_feedback_acknowledged', title: 'Your feedback was reviewed',
      body: internalNote || 'Your feedback has been reviewed by the BizTask team.',
      module: 'Client Reviews', entityId: result.rows[0].id, targetRoute: 'clients',
      dedupeKey: `client-feedback:${result.rows[0].id}:acknowledged`,
    }, req.user.id);
    return res.json({ success: true, feedback: mapFeedbackRow(result.rows[0]) });
  } catch (error) {
    console.error('Acknowledge client feedback error:', error);
    return res.status(500).json({ success: false, message: 'Failed to acknowledge feedback.' });
  }
};
