/**
 * Centralized mock data & workflow synchronization helpers for Task 1.11 — Reviews & Reports.
 * Connects Task Management submissions, Employee/Attendance Daily Reports, and Client Feedback.
 *
 * IMPORTANT:
 * - Workflow guardrails here demonstrate documented review rules in UI only;
 *   authoritative RBAC, deliverable storage downloads, WhatsApp reminders,
 *   and ExcelJS / PDFKit report generation must be enforced by the backend.
 */


export const REVIEW_STATUS_LABELS = [
  'Submitted',
  'Pending Internal Review',
  'Changes Requested',
  'Internally Approved',
  'Client Review',
  'Completed',
];

export const DAILY_REPORT_STATUSES = ['Submitted', 'Pending', 'Missing'];
export const FEEDBACK_OUTCOMES = ['Approved', 'Changes Requested', 'Rejected'];

export function mapTaskToReviewStatus(task) {
  if (!task) return 'Submitted';
  switch (task.status) {
    case 'Submitted':
      return 'Submitted';
    case 'Internal Review':
      return 'Pending Internal Review';
    case 'Changes Requested':
      return 'Changes Requested';
    case 'Client Review':
      return 'Client Review';
    case 'Completed':
      return 'Completed';
    default:
      return task.status;
  }
}

export function buildSubmissionVersions(task) {
  const employeeName = task.assignedEmployee || '';
  if (Array.isArray(task.submissionVersions) && task.submissionVersions.length > 0) {
    return task.submissionVersions.map((version) => ({
      ...version,
      versionNumber: version.versionNumber || null,
      versionLabel: version.versionLabel || '',
      employeeName: version.employeeName || employeeName,
      deliverables: Array.isArray(version.deliverables) ? version.deliverables : [],
      submissionNotes: version.submissionNotes || '',
      submittedAt: version.submittedAt || '',
      submittedDate: version.submittedDate || '',
    }));
  }
  const deliverables = Array.isArray(task.deliverables) ? task.deliverables : [];
  if (!deliverables.length) return [];
  return deliverables.map((deliverable, index) => ({
    id: deliverable.id || `deliverable-${task.id}-${index}`,
    versionNumber: Number(String(deliverable.version || '').replace(/^v/i, '')) || null,
    versionLabel: deliverable.version || '',
    employeeName: deliverable.submittedBy || employeeName,
    submittedAt: deliverable.submittedAt || deliverable.date || '',
    submittedDate: deliverable.date || '',
    submissionNotes: deliverable.submissionNotes || '',
    completedWorkDescription: deliverable.completedWorkDescription || '',
    deliverables: [deliverable],
    outcome: mapTaskToReviewStatus(task),
    reviewer: '', reviewedAt: '', feedback: '',
  }));
}
export function buildTaskReviewRecords(tasks = [], employees = []) {
  const reviewableStatuses = new Set(['Submitted', 'Internal Review', 'Changes Requested', 'Client Review', 'Completed']);
  const employeeLookup = new Map(employees.filter((employee) => employee?.fullName).map((employee) => [employee.fullName, employee]));
  return tasks.filter((task) => reviewableStatuses.has(task.status) || (task.deliverables && task.deliverables.length > 0)).map((task) => {
    const submissionVersions = buildSubmissionVersions(task);
    const latestVersion = submissionVersions.at(-1) || null;
    const reviewStatus = mapTaskToReviewStatus(task);
    const isClientPending = Boolean(task.clientApprovalRequired && task.status === 'Client Review');
    const canReviewInternally = task.status === 'Submitted' || task.status === 'Internal Review';
    const employeeName = task.assignedEmployee || '';
    const matchedEmployee = employees.find((employee) => employee.userId === task.assignedEmployeeId || employee.id === task.assignedEmployeeId) || employeeLookup.get(employeeName) || null;
    const versionCount = submissionVersions.length;
    return {
      id: `REV-${task.id}`, taskId: task.id, task, title: task.title, description: task.description,
      instructions: task.instructions || '', priority: task.priority || 'Medium', dueDate: task.dueDate || '',
      clientId: task.clientId, clientName: task.clientName || '', projectId: task.projectId,
      projectName: task.projectName || '', department: task.department,
      employeeId: matchedEmployee?.id || task.assignedEmployeeId || null, employeeName,
      employeeInitials: matchedEmployee?.initials || '', employeeAvatarUrl: matchedEmployee?.avatarUrl || null,
      employeeDesignation: matchedEmployee?.designation || '', reviewerName: task.teamLeadName || '', reviewStatus,
      submittedAt: latestVersion?.submittedAt || '', submittedDate: latestVersion?.submittedDate || '',
      submissionNotes: latestVersion?.submissionNotes || '', completedWorkDescription: latestVersion?.completedWorkDescription || '',
      deliverables: task.deliverables || [], attachmentCount: (task.deliverables || []).length,
      submissionVersions, submissionVersionCount: versionCount, latestVersionLabel: latestVersion?.versionLabel || '',
      isRevisedSubmission: versionCount > 1, reviewHistory: task.reviewHistory || [],
      revisions: submissionVersions.map((version) => ({ version: version.versionLabel || '', date: version.submittedAt || '', note: version.feedback || version.submissionNotes || '' })),
      timeline: task.timeline || [], clientApprovalRequired: Boolean(task.clientApprovalRequired), isClientPending, canReviewInternally,
    };
  });
}
/**
 * Returns only submissions the current Team Lead is authorized to review:
 * scoped to her teams/assigned team tasks and excluding her own personal submissions
 * (self-approval is never permitted).
 */
export function getAuthorizedTeamReviews(
  tasks = [],
  { leadName = '', authorizedTeamIds = new Set(), teamEmployeeNames = new Set(), employees = [] },
) {
  const allReviews = buildTaskReviewRecords(tasks, employees);
  return allReviews.filter((rev) => {
    const task = rev.task;
    if (!task) return false;
    if (!task.assignedEmployee || task.assignedEmployee === leadName) return false;
    return (
      task.teamLeadName === leadName ||
      (task.teamId && authorizedTeamIds.has(task.teamId)) ||
      teamEmployeeNames.has(task.assignedEmployee)
    );
  });
}

/**
 * Applies a Team Lead / Reviewer decision cleanly while enforcing:
 * - Self-approval prohibition
 * - Mandatory written feedback when requesting changes (>= 10 characters)
 * - No bypassing required client approval
 * - Full version history preservation
 * - Notification event preparation for Employee and Client portals
 */
export function applyTaskReviewDecision({
  task,
  decisionType,
  comment = '',
  reviewerName = 'Riya Kulkarni',
  reviewerRoleLabel = 'Team Lead',
  timestampLabel = new Date().toISOString(),
}) {
  if (!task) {
    return { error: 'Submission record not found.' };
  }

  if (task.assignedEmployee && task.assignedEmployee === reviewerName) {
    return {
      error: 'Self-approval is blocked: you cannot approve or review your own submitted work.',
    };
  }

  const trimmedComment = (comment || '').trim();
  if (decisionType === 'changes' && trimmedComment.length < 10) {
    return {
      error: 'Please enter meaningful revision feedback (at least 10 characters) before requesting changes.',
    };
  }

  if (
    (decisionType === 'approve-internal' || decisionType === 'changes') &&
    task.status !== 'Submitted' &&
    task.status !== 'Internal Review'
  ) {
    return {
      error: `Task ${task.id} is currently ${task.status} and cannot be reviewed internally in this stage.`,
    };
  }

  const reviewerStamp = `${reviewerName} (${reviewerRoleLabel})`;
  let nextStatus = task.status;
  let nextProgress = task.progress;
  let historyDecision = '';
  let timelineText = '';
  let versionOutcome = '';
  const notificationEvents = [];

  if (decisionType === 'start-internal') {
    nextStatus = 'Internal Review';
    historyDecision = 'In Internal Review';
    versionOutcome = 'Pending Internal Review';
    timelineText = `${reviewerName} moved submission to Internal Review.`;
  } else if (decisionType === 'approve-internal') {
    historyDecision = 'Approved Internally';
    versionOutcome = 'Approved Internally';
    if (task.clientApprovalRequired) {
      nextStatus = 'Client Review';
      nextProgress = 95;
      timelineText = `${reviewerName} approved work internally and routed deliverable to Client Review (${task.clientName || 'Client'}).`;
      notificationEvents.push(
        {
          targetRole: 'employee',
          recipientName: task.assignedEmployee,
          category: 'Task Approved',
          title: `Work approved internally: ${task.id}`,
          detail: `${reviewerName} approved "${task.title}" and forwarded it to Client Review.`,
          moduleRouteId: 'my-tasks',
          relatedRecordId: task.id,
          iconName: 'reviews-reports',
        },
        {
          targetRole: 'client',
          recipientName: task.clientName || 'Client Portal',
          category: 'Client Review',
          title: `Deliverable ready for Client Review: ${task.title}`,
          detail: `${task.id} approved by ${reviewerName} and queued for ${task.clientName || 'Client'} sign-off.`,
          moduleRouteId: 'tasks',
          relatedRecordId: task.id,
          iconName: 'clients',
        },
      );
    } else {
      nextStatus = 'Completed';
      nextProgress = 100;
      timelineText = `${reviewerName} approved work internally and marked ${task.id} Completed.`;
      notificationEvents.push({
        targetRole: 'employee',
        recipientName: task.assignedEmployee,
        category: 'Task Completed',
        title: `Submission approved & completed: ${task.id}`,
        detail: `${reviewerName} approved "${task.title}". Task is now marked Completed.`,
        moduleRouteId: 'my-tasks',
        relatedRecordId: task.id,
        iconName: 'reviews-reports',
      });
    }
  } else if (decisionType === 'changes') {
    nextStatus = 'Changes Requested';
    nextProgress = 65;
    historyDecision = 'Changes Requested';
    versionOutcome = 'Changes Requested';
    timelineText = `${reviewerName} requested revisions from ${task.assignedEmployee || 'assignee'}: ${trimmedComment}`;
    notificationEvents.push({
      targetRole: 'employee',
      recipientName: task.assignedEmployee,
      category: 'Changes Requested',
      title: `Revision requested on ${task.id}`,
      detail: `${reviewerName} requested changes on "${task.title}": ${trimmedComment}`,
      moduleRouteId: 'my-tasks',
      relatedRecordId: task.id,
      iconName: 'reviews-reports',
    });
  }

  const existingVersions = buildSubmissionVersions(task);
  const updatedVersions = existingVersions.map((ver, idx) =>
    idx === existingVersions.length - 1
      ? {
          ...ver,
          outcome: versionOutcome || ver.outcome,
          reviewer: reviewerStamp,
          reviewedAt: timestampLabel,
          feedback:
            trimmedComment ||
            (decisionType === 'approve-internal'
              ? 'Approved internally without additional changes.'
              : ver.feedback),
        }
      : ver,
  );

  const updatedTask = {
    ...task,
    status: nextStatus,
    progress: typeof nextProgress === 'number' ? nextProgress : task.progress,
    submissionVersions: updatedVersions,
    reviewHistory: [
      ...(task.reviewHistory || []),
      {
        id: `rev-${Date.now()}`,
        version: updatedVersions[updatedVersions.length - 1]?.versionLabel || '',
        reviewer: reviewerStamp,
        decision: historyDecision,
        note: trimmedComment || `Moved to ${nextStatus}.`,
        timestamp: timestampLabel,
      },
    ],
    timeline: [
      ...(task.timeline || []),
      { id: `tl-${Date.now()}`, text: timelineText, timestamp: timestampLabel },
    ],
  };

  return {
    updatedTask,
    nextStatus,
    notificationEvents,
    timelineText,
  };
}

export const INITIAL_CLIENT_FEEDBACK = [
  {
    id: 'FB-601',
    clientId: 'cli-3',
    clientName: 'Harbor Health',
    projectId: 'prj-3',
    projectName: 'SEO & Growth Retainer',
    taskId: 'TSK-1045',
    deliverableName: 'harbor-landing-copy-v1.docx',
    feedbackDate: '2026-12-16',
    outcome: 'Changes Requested',
    summary: 'Soften clinical efficacy wording in section 3 and add updated compliance disclaimer.',
    fullComments:
      'The overall structure and keyword alignment are strong. Before publishing on the clinic landing pages, legal review asked us to soften the phrasing in section 3 and include the updated 2026 regional disclaimer footer.',
    assignedTeam: 'SEO & Growth',
    revisions: [
      { version: 'v1', date: 'Dec 14, 2026', note: 'Submitted landing copy draft for client audit.' },
      { version: 'Revision Requested', date: 'Dec 16, 2026', note: 'Legal compliance comment added by Dr. Kabir Sen.' },
    ],
  },
  {
    id: 'FB-602',
    clientId: 'cli-3',
    clientName: 'Harbor Health',
    projectId: 'prj-3',
    projectName: 'SEO & Growth Retainer',
    taskId: 'TSK-1047',
    deliverableName: 'harbor-nov-growth-report.pdf',
    feedbackDate: '2026-12-15',
    outcome: 'Approved',
    summary: 'Approved November organic traffic and conversion summary for Q4 archive.',
    fullComments:
      'All clinic traffic figures reconcile cleanly with our internal appointment booking telemetry. Approved to finalize and archive for Q4 stakeholder distribution.',
    assignedTeam: 'SEO & Growth',
    revisions: [
      { version: 'v1', date: 'Dec 13, 2026', note: 'Submitted by Rohan Desai and verified by Ananya Sharma.' },
      { version: 'Client Approved', date: 'Dec 15, 2026', note: 'Approved by Harbor Health Marketing.' },
    ],
  },
  {
    id: 'FB-603',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    taskId: 'TSK-1031',
    deliverableName: 'q4-social-templates.zip',
    feedbackDate: '2026-12-04',
    outcome: 'Approved',
    summary: 'Approved modular Q4 social launch templates for flagship campaign rollout.',
    fullComments:
      'Clean hierarchy and crisp brand contrast across carousel and story presets. Ready to reuse across December promotional drops.',
    assignedTeam: 'Brand Studio',
    revisions: [
      { version: 'v1', date: 'Dec 04, 2026', note: 'Approved by Nikhil Malhotra (VP Marketing).' },
    ],
  },
  {
    id: 'FB-604',
    clientId: 'cli-2',
    clientName: 'Verve Logistics',
    projectId: 'prj-2',
    projectName: 'Client Portal Onboarding Sync',
    taskId: 'TSK-1042',
    deliverableName: 'verve-staging-data-mapping-v0.pdf',
    feedbackDate: '2026-12-12',
    outcome: 'Rejected',
    summary: 'Rejected initial warehouse region field mapping due to legacy ERP branch codes.',
    fullComments:
      'The initial warehouse code mapping referenced deprecated 2024 hub identifiers. Please regenerate the verification matrix using our updated West Zone hub codes supplied via Google Form intake.',
    assignedTeam: 'Client Onboarding',
    revisions: [
      { version: 'v0', date: 'Dec 12, 2026', note: 'Rejected by Verve Operations due to legacy branch codes.' },
      { version: 'v1 Resubmitted', date: 'Dec 16, 2026', note: 'Updated report submitted to Internal Review (TSK-1042).' },
    ],
  },
];
