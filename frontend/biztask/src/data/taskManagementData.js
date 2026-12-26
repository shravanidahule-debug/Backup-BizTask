/**
 * Realistic mock data, workflow transition rules, and frontend permission helpers
 * for Task 1.3 — Super Admin Task Management Module.
 *
 * IMPORTANT: Workflow validation and RBAC checks here are for frontend UX only;
 * backend APIs must enforce all permissions and workflow rules authoritatively.
 */

export const TASK_STATUSES = [
  'Pending',
  'In Progress',
  'Submitted',
  'Internal Review',
  'Changes Requested',
  'Client Review',
  'Completed',
];

export const TASK_PRIORITIES = ['High', 'Medium', 'Low'];

export const DEPARTMENTS = [
  'Creative & Content',
  'Platform Ops',
  'Growth Marketing',
  'Finance & Admin',
  'Sales & BD',
  'People Ops',
];

export const TEAM_LEADS = [
  { id: 'tl-1', name: 'Riya Kulkarni', department: 'Creative & Content' },
  { id: 'tl-2', name: 'Siddharth Rao', department: 'Platform Ops' },
  { id: 'tl-3', name: 'Ananya Sharma', department: 'Growth Marketing' },
  { id: 'tl-4', name: 'Vikram Joshi', department: 'Finance & Admin' },
  { id: 'tl-5', name: 'Neha Verma', department: 'Sales & BD' },
  { id: 'tl-6', name: 'Priya Menon', department: 'People Ops' },
];

export const CLIENTS = [
  { id: 'cli-1', name: 'Northstar Retail' },
  { id: 'cli-2', name: 'Verve Logistics' },
  { id: 'cli-3', name: 'Harbor Health' },
  { id: 'cli-4', name: 'Apex FinServe' },
];

import { getTodayDateStr } from '../utils/dateTime';

export const PROJECTS = [
  { id: 'prj-1', name: 'Q4 Brand Campaign Rollout', clientId: 'cli-1', clientName: 'Northstar Retail' },
  { id: 'prj-5', name: 'Holiday Lookbook Launch', clientId: 'cli-1', clientName: 'Northstar Retail' },
  { id: 'prj-2', name: 'Client Portal Onboarding Sync', clientId: 'cli-2', clientName: 'Verve Logistics' },
  { id: 'prj-3', name: 'SEO & Growth Retainer', clientId: 'cli-3', clientName: 'Harbor Health' },
  { id: 'prj-6', name: 'Q1 Lead Funnel Setup', clientId: 'cli-4', clientName: 'Apex FinServe' },
  { id: 'prj-4', name: 'Annual Finance & Invoice Audit', clientId: null, clientName: null },
];

export const MOCK_REFERENCE_TODAY = getTodayDateStr();

/**
 * Frontend-only workflow transition guardrails matching Section 4 of the System Requirements.
 */
export function getAllowedNextStatuses(task) {
  if (!task) return [];
  switch (task.status) {
    case 'Pending':
      return ['In Progress'];
    case 'In Progress':
      return ['Submitted'];
    case 'Submitted':
      return ['Internal Review'];
    case 'Internal Review':
      return task.clientApprovalRequired
        ? ['Client Review', 'Changes Requested']
        : ['Completed', 'Changes Requested'];
    case 'Changes Requested':
      return ['In Progress', 'Submitted'];
    case 'Client Review':
      return ['Completed', 'Changes Requested'];
    case 'Completed':
      return [];
    default:
      return [];
  }
}

export function validateStatusTransition(task, targetStatus) {
  if (!task || task.status === targetStatus) {
    return { valid: true };
  }

  if (targetStatus === 'Client Review' && !task.clientApprovalRequired) {
    return {
      valid: false,
      reason: 'Client Review is not enabled for this task.',
    };
  }

  const allowed = getAllowedNextStatuses(task);
  if (!allowed.includes(targetStatus)) {
    if (task.status === 'Internal Review' && targetStatus === 'Completed' && task.clientApprovalRequired) {
      return {
        valid: false,
        reason: 'This task requires Client Review before it can be marked Completed.',
      };
    }
    if (targetStatus === 'Completed') {
      return {
        valid: false,
        reason: `Cannot move directly from ${task.status} to Completed without required review steps.`,
      };
    }
    const nextText = allowed.length > 0 ? allowed.join(' or ') : 'none (task is Completed)';
    return {
      valid: false,
      reason: `Invalid transition from ${task.status} to ${targetStatus}. Allowed next stage: ${nextText}.`,
    };
  }

  return { valid: true };
}

/**
 * Mock frontend permission helper (UI presentation only; backend enforces real RBAC).
 */
export function canPerformTaskAction(role, action) {
  const isPrivileged = role === 'super_admin' || role === 'admin';
  if (action === 'view') return true;
  if (action === 'create' || action === 'edit' || action === 'delete') return isPrivileged;
  return false;
}

export function isTaskOverdue(task, referenceDate = MOCK_REFERENCE_TODAY) {
  if (!task || !task.dueDate) return false;
  const status = String(task.status || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (status !== 'pending' && status !== 'in progress') return false;
  return task.dueDate < referenceDate;
}

export function getClientApprovalLabel(task) {
  if (!task.clientApprovalRequired) return 'Not Required';
  if (task.status === 'Completed') return 'Client Approved';
  if (task.status === 'Client Review') return 'Awaiting Client Review';
  if (task.status === 'Changes Requested' && task.clientChangesRequested) {
    return 'Client Requested Changes';
  }
  return 'Pending Internal Approval';
}

export function getDefaultTaskProgress(task) {
  if (!task) return 0;
  if (typeof task.progress === 'number' && Number.isFinite(task.progress)) {
    return Math.min(100, Math.max(0, Math.round(task.progress)));
  }
  switch (task.status) {
    case 'Completed':
      return 100;
    case 'Client Review':
      return 95;
    case 'Internal Review':
      return 90;
    case 'Submitted':
      return 85;
    case 'Changes Requested':
      return 60;
    case 'In Progress':
      return 45;
    default:
      return 0;
  }
}

export function getTaskAssignedBy(task) {
  if (!task) return 'Aarav Mehta (Super Admin)';
  return task.assignedBy || 'Aarav Mehta (Super Admin)';
}

export function getPersonalTasksForUser(tasks = [], assigneeName = '') {
  if (!assigneeName) return [];
  return tasks.filter((t) => t.assignedEmployee === assigneeName);
}

/**
 * Self-approval is always forbidden: a user cannot approve work they personally submitted.
 */
export function canSelfApprovePersonalTask(task, userName) {
  if (!task || !userName) return false;
  return task.assignedEmployee !== userName;
}

export const TEAM_LEAD_KANBAN_STAGES = [
  'Unassigned',
  'Pending',
  'In Progress',
  'Submitted',
  'Internal Review',
  'Changes Requested',
  'Client Review',
  'Completed',
];

/**
 * Resolves Team Lead's scoped tasks from the single shared `tasks` array.
 */
export function getScopedTeamTasks(tasks = [], { leadName, authorizedTeamIds = new Set(), teamEmployeeNames = new Set(), teamEmployeeIds = new Set() }) {
  return tasks.filter(
    (t) =>
      t.teamLeadName === leadName ||
      (t.teamId && authorizedTeamIds.has(t.teamId)) ||
      (t.assignedEmployee && (teamEmployeeNames.has(t.assignedEmployee) || teamEmployeeIds.has(String(t.assignedEmployee)))) ||
      (t.assignedEmployeeId && teamEmployeeIds.has(String(t.assignedEmployeeId))),
  );
}

/**
 * Computes factual active assigned task count for an employee without inventing arbitrary scores.
 */
export function getEmployeeActiveTaskCount(tasks = [], employeeName = '') {
  if (!employeeName) return 0;
  return tasks.filter(
    (t) => t.assignedEmployee === employeeName && t.status !== 'Completed',
  ).length;
}

/**
 * Validates workflow transitions for Team Lead Kanban/details without bypassing
 * employee work submissions or authorized approvals.
 */
export function validateTeamLeadStageTransition(task, targetStage) {
  if (!task) return { valid: false, reason: 'Task not found.' };
  const currentStage =
    !task.assignedEmployee && task.status === 'Pending' ? 'Unassigned' : task.status;

  if (currentStage === targetStage) return { valid: true };

  if (targetStage === 'Unassigned') {
    return {
      valid: false,
      reason: 'Use Reassign to transfer work between team members instead of unassigning completed assignments.',
    };
  }

  if (currentStage === 'Unassigned') {
    return {
      valid: false,
      reason: 'Use the Assign button to delegate an unassigned task to an active team member.',
    };
  }

  if (
    (currentStage === 'Pending' || currentStage === 'In Progress') &&
    (targetStage === 'Submitted' ||
      targetStage === 'Internal Review' ||
      targetStage === 'Client Review' ||
      targetStage === 'Completed')
  ) {
    return {
      valid: false,
      reason: 'Cannot bypass employee submission or review approvals via drag-and-drop.',
    };
  }

  if (
    (currentStage === 'Submitted' || currentStage === 'Internal Review') &&
    targetStage === 'Completed' &&
    task.clientApprovalRequired
  ) {
    return {
      valid: false,
      reason: 'This task requires Client Review before it can be marked Completed.',
    };
  }

  if (targetStage === 'Pending' && currentStage !== 'Pending') {
    return {
      valid: false,
      reason: 'Assigned tasks cannot move backward to Pending once work has started.',
    };
  }

  return validateStatusTransition(task, targetStage);
}

export const INITIAL_TASKS = [
  {
    id: 'TSK-1041',
    title: 'Finalize December Content Calendar creatives',
    description:
      'Review and lock static carousel assets and copy variations for Northstar Retail holiday campaign posts.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedEmployee: 'Karan Nair',
    priority: 'High',
    startDate: '2026-12-12',
    dueDate: '2026-12-19',
    createdAt: '2026-12-12T09:30:00Z',
    status: 'Client Review',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-1', name: 'campaign-brief-v2.pdf', size: '1.4 MB' },
    ],
    deliverables: [
      { id: 'del-1', name: 'december-creatives-pack.zip', submittedBy: 'Karan Nair', date: 'Dec 17, 2026' },
    ],
    reviewHistory: [
      {
        id: 'rev-1',
        reviewer: 'Riya Kulkarni (Team Lead)',
        decision: 'Approved Internally',
        note: 'Brand colors and copy verified. Forwarded for client review.',
        timestamp: 'Dec 17, 2026 · 4:15 PM',
      },
    ],
    timeline: [
      { id: 'tl-e1', text: 'Task created by Super Admin and assigned to Riya Kulkarni.', timestamp: 'Dec 12, 2026 · 9:30 AM' },
      { id: 'tl-e2', text: 'Riya Kulkarni assigned task to Karan Nair.', timestamp: 'Dec 12, 2026 · 11:05 AM' },
      { id: 'tl-e3', text: 'Karan Nair submitted deliverable for internal review.', timestamp: 'Dec 17, 2026 · 2:40 PM' },
      { id: 'tl-e4', text: 'Internal review approved; moved to Client Review.', timestamp: 'Dec 17, 2026 · 4:15 PM' },
    ],
  },
  {
    id: 'TSK-1042',
    title: 'Verify Verve Logistics Google Form onboarding',
    description:
      'Cross-check synchronized Google Sheets onboarding rows, validate domain access, and prepare client welcome workspace.',
    clientId: 'cli-2',
    clientName: 'Verve Logistics',
    projectId: 'prj-2',
    projectName: 'Client Portal Onboarding Sync',
    department: 'Platform Ops',
    teamLeadId: 'tl-2',
    teamLeadName: 'Siddharth Rao',
    assignedEmployee: 'Meera Iyer',
    priority: 'High',
    startDate: '2026-12-11',
    dueDate: '2026-12-16',
    createdAt: '2026-12-11T10:15:00Z',
    status: 'Internal Review',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-2', name: 'verve-onboarding-checklist.pdf', size: '620 KB' },
    ],
    deliverables: [
      { id: 'del-2', name: 'onboarding-verification-report.pdf', submittedBy: 'Meera Iyer', date: 'Dec 16, 2026' },
    ],
    reviewHistory: [],
    timeline: [
      { id: 'tl-e5', text: 'Task created by Super Admin and assigned to Siddharth Rao.', timestamp: 'Dec 11, 2026 · 10:15 AM' },
      { id: 'tl-e6', text: 'Siddharth Rao assigned task to Meera Iyer.', timestamp: 'Dec 11, 2026 · 11:30 AM' },
      { id: 'tl-e7', text: 'Meera Iyer submitted verification report; moved to Internal Review.', timestamp: 'Dec 16, 2026 · 5:20 PM' },
    ],
  },
  {
    id: 'TSK-1043',
    title: 'Prepare weekly attendance export (PDF & Excel)',
    description:
      'Compile present, WFH, half-day, and leave logs across all departments for leadership review.',
    clientId: null,
    clientName: null,
    projectId: 'prj-4',
    projectName: 'Annual Finance & Invoice Audit',
    department: 'People Ops',
    teamLeadId: 'tl-6',
    teamLeadName: 'Priya Menon',
    assignedEmployee: 'Devika Sengupta',
    priority: 'Medium',
    startDate: '2026-12-15',
    dueDate: '2026-12-21',
    createdAt: '2026-12-15T08:45:00Z',
    status: 'In Progress',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [
      { id: 'tl-e8', text: 'Task created by Super Admin and assigned to Priya Menon.', timestamp: 'Dec 15, 2026 · 8:45 AM' },
      { id: 'tl-e9', text: 'Priya Menon assigned task to Devika Sengupta.', timestamp: 'Dec 15, 2026 · 10:00 AM' },
    ],
  },
  {
    id: 'TSK-1044',
    title: 'Follow up on overdue invoice #BT-2041',
    description:
      'Send formal payment reminder and reconcile November retainer breakdown for Northstar Retail.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Finance & Admin',
    teamLeadId: 'tl-4',
    teamLeadName: 'Vikram Joshi',
    assignedEmployee: null,
    priority: 'High',
    startDate: '2026-12-18',
    dueDate: '2026-12-22',
    createdAt: '2026-12-18T09:00:00Z',
    status: 'Pending',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-3', name: 'invoice-BT-2041.pdf', size: '310 KB' },
    ],
    deliverables: [],
    reviewHistory: [],
    timeline: [
      { id: 'tl-e10', text: 'Task created by Super Admin and assigned to Vikram Joshi (Team Lead).', timestamp: 'Dec 18, 2026 · 9:00 AM' },
    ],
  },
  {
    id: 'TSK-1045',
    title: 'Revise Harbor Health landing page keyword copy',
    description:
      'Address feedback on clinical compliance phrasing and update H2 metadata tags before re-submission.',
    clientId: 'cli-3',
    clientName: 'Harbor Health',
    projectId: 'prj-3',
    projectName: 'SEO & Growth Retainer',
    department: 'Growth Marketing',
    teamLeadId: 'tl-3',
    teamLeadName: 'Ananya Sharma',
    assignedEmployee: 'Rohan Desai',
    priority: 'Medium',
    startDate: '2026-12-10',
    dueDate: '2026-12-17',
    createdAt: '2026-12-10T11:00:00Z',
    status: 'Changes Requested',
    clientApprovalRequired: true,
    clientChangesRequested: true,
    attachments: [
      { id: 'att-4', name: 'harbor-seo-guidelines.docx', size: '480 KB' },
    ],
    deliverables: [
      { id: 'del-3', name: 'harbor-landing-copy-v1.docx', submittedBy: 'Rohan Desai', date: 'Dec 14, 2026' },
    ],
    reviewHistory: [
      {
        id: 'rev-2',
        reviewer: 'Harbor Health (Client)',
        decision: 'Changes Requested',
        note: 'Please soften claims in section 3 and include updated disclaimer footer.',
        timestamp: 'Dec 16, 2026 · 1:10 PM',
      },
    ],
    timeline: [
      { id: 'tl-e11', text: 'Task created by Super Admin and assigned to Ananya Sharma.', timestamp: 'Dec 10, 2026 · 11:00 AM' },
      { id: 'tl-e12', text: 'Client requested revisions during Client Review.', timestamp: 'Dec 16, 2026 · 1:10 PM' },
    ],
  },
  {
    id: 'TSK-1046',
    title: 'Submit Q1 lead pipeline stage automation spec',
    description:
      'Document lead qualification criteria across New, Contacted, Interested, Converted, and Lost stages.',
    clientId: 'cli-4',
    clientName: 'Apex FinServe',
    projectId: 'prj-6',
    projectName: 'Q1 Lead Funnel Setup',
    department: 'Sales & BD',
    teamLeadId: 'tl-5',
    teamLeadName: 'Neha Verma',
    assignedEmployee: 'Arjun Kapoor',
    priority: 'Medium',
    startDate: '2026-12-13',
    dueDate: '2026-12-20',
    createdAt: '2026-12-13T10:30:00Z',
    status: 'Submitted',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [
      { id: 'del-4', name: 'q1-pipeline-stage-spec.pdf', submittedBy: 'Arjun Kapoor', date: 'Dec 18, 2026' },
    ],
    reviewHistory: [],
    timeline: [
      { id: 'tl-e13', text: 'Task created by Super Admin and assigned to Neha Verma.', timestamp: 'Dec 13, 2026 · 10:30 AM' },
      { id: 'tl-e14', text: 'Arjun Kapoor submitted deliverable for Team Lead review.', timestamp: 'Dec 18, 2026 · 11:20 AM' },
    ],
  },
  {
    id: 'TSK-1047',
    title: 'Publish Harbor Health November growth summary',
    description:
      'Deliver before/after traffic and conversion comparison report for November retainer close.',
    clientId: 'cli-3',
    clientName: 'Harbor Health',
    projectId: 'prj-3',
    projectName: 'SEO & Growth Retainer',
    department: 'Growth Marketing',
    teamLeadId: 'tl-3',
    teamLeadName: 'Ananya Sharma',
    assignedEmployee: 'Rohan Desai',
    priority: 'Low',
    startDate: '2026-12-05',
    dueDate: '2026-12-15',
    createdAt: '2026-12-05T09:10:00Z',
    status: 'Completed',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [
      { id: 'del-5', name: 'harbor-nov-growth-report.pdf', submittedBy: 'Rohan Desai', date: 'Dec 13, 2026' },
    ],
    reviewHistory: [
      {
        id: 'rev-3',
        reviewer: 'Ananya Sharma (Team Lead)',
        decision: 'Approved Internally',
        note: 'Metrics reconciled cleanly.',
        timestamp: 'Dec 14, 2026 · 11:00 AM',
      },
      {
        id: 'rev-4',
        reviewer: 'Harbor Health (Client)',
        decision: 'Approved',
        note: 'Approved for Q4 archive.',
        timestamp: 'Dec 15, 2026 · 3:40 PM',
      },
    ],
    timeline: [
      { id: 'tl-e15', text: 'Task created by Super Admin and assigned to Ananya Sharma.', timestamp: 'Dec 05, 2026 · 9:10 AM' },
      { id: 'tl-e16', text: 'Client approved deliverable; task marked Completed.', timestamp: 'Dec 15, 2026 · 3:40 PM' },
    ],
  },
  {
    id: 'TSK-1048',
    title: 'Prepare Holiday Lookbook shot-list & storyboard',
    description:
      'Outline studio deliverables, talent schedule, and approval milestones for Holiday Lookbook Launch.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-5',
    projectName: 'Holiday Lookbook Launch',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedEmployee: null,
    priority: 'Medium',
    startDate: '2026-12-18',
    dueDate: '2026-12-26',
    createdAt: '2026-12-18T11:45:00Z',
    status: 'Pending',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-5', name: 'lookbook-moodboard.pdf', size: '3.2 MB' },
    ],
    deliverables: [],
    reviewHistory: [],
    timeline: [
      { id: 'tl-e17', text: 'Task created by Super Admin and assigned to Riya Kulkarni.', timestamp: 'Dec 18, 2026 · 11:45 AM' },
    ],
  },
  {
    id: 'TSK-1049',
    title: 'Configure role permissions audit log retention',
    description:
      'Verify event telemetry fields for Super Admin and Admin account protection policies.',
    clientId: null,
    clientName: null,
    projectId: 'prj-4',
    projectName: 'Annual Finance & Invoice Audit',
    department: 'Platform Ops',
    teamLeadId: 'tl-2',
    teamLeadName: 'Siddharth Rao',
    assignedEmployee: 'Meera Iyer',
    priority: 'High',
    startDate: '2026-12-14',
    dueDate: '2026-12-23',
    createdAt: '2026-12-14T14:20:00Z',
    status: 'In Progress',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [
      { id: 'tl-e18', text: 'Task created by Super Admin and assigned to Siddharth Rao.', timestamp: 'Dec 14, 2026 · 2:20 PM' },
      { id: 'tl-e19', text: 'Siddharth Rao assigned task to Meera Iyer.', timestamp: 'Dec 14, 2026 · 4:00 PM' },
    ],
  },
  {
    id: 'TSK-1050',
    title: 'Reconcile Q4 vendor payout schedule',
    description:
      'Match approved vendor invoices against December disbursement batch.',
    clientId: null,
    clientName: null,
    projectId: 'prj-4',
    projectName: 'Annual Finance & Invoice Audit',
    department: 'Finance & Admin',
    teamLeadId: 'tl-4',
    teamLeadName: 'Vikram Joshi',
    assignedEmployee: 'Sneha Kulkarni',
    priority: 'Low',
    startDate: '2026-12-06',
    dueDate: '2026-12-14',
    createdAt: '2026-12-06T09:00:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [
      { id: 'del-6', name: 'q4-vendor-reconciliation.xlsx', submittedBy: 'Sneha Kulkarni', date: 'Dec 13, 2026' },
    ],
    reviewHistory: [
      {
        id: 'rev-5',
        reviewer: 'Vikram Joshi (Team Lead)',
        decision: 'Approved Internally',
        note: 'All receipts verified; task completed.',
        timestamp: 'Dec 14, 2026 · 10:15 AM',
      },
    ],
    timeline: [
      { id: 'tl-e20', text: 'Task created by Super Admin and assigned to Vikram Joshi.', timestamp: 'Dec 06, 2026 · 9:00 AM' },
      { id: 'tl-e21', text: 'Internal approval completed; task marked Completed.', timestamp: 'Dec 14, 2026 · 10:15 AM' },
    ],
  },
  {
    id: 'TSK-1031',
    title: 'Design Northstar Q4 launch social templates',
    description: 'Create modular Figma-approved layout templates for Q4 product drops.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedEmployee: 'Karan Nair',
    priority: 'High',
    startDate: '2026-12-01',
    dueDate: '2026-12-04',
    createdAt: '2026-12-01T09:00:00Z',
    status: 'Completed',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [{ id: 'del-31', name: 'q4-social-templates.zip', submittedBy: 'Karan Nair', date: 'Dec 04, 2026' }],
    reviewHistory: [],
    timeline: [{ id: 'tl-31', text: 'Client approved Q4 social templates.', timestamp: 'Dec 04, 2026 · 4:00 PM' }],
  },
  {
    id: 'TSK-1032',
    title: 'Deliver Winter Lookbook typography guide',
    description: 'Finalize print and web typography pairings for Northstar Winter Lookbook.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-5',
    projectName: 'Holiday Lookbook Launch',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedEmployee: 'Karan Nair',
    priority: 'Medium',
    startDate: '2026-12-08',
    dueDate: '2026-12-11',
    createdAt: '2026-12-08T09:30:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [{ id: 'del-32', name: 'lookbook-type-guide.pdf', submittedBy: 'Karan Nair', date: 'Dec 11, 2026' }],
    reviewHistory: [],
    timeline: [{ id: 'tl-32', text: 'Approved internally by Riya Kulkarni.', timestamp: 'Dec 11, 2026 · 2:10 PM' }],
  },
  {
    id: 'TSK-1033',
    title: 'Export November brand asset pack',
    description: 'Package approved campaign banners and archive source files.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedEmployee: 'Karan Nair',
    priority: 'Low',
    startDate: '2026-11-12',
    dueDate: '2026-11-18',
    createdAt: '2026-11-12T10:00:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [{ id: 'tl-33', text: 'Completed and archived.', timestamp: 'Nov 18, 2026 · 5:00 PM' }],
  },
  {
    id: 'TSK-1034',
    title: 'Audit Verve Logistics API webhook mapping',
    description: 'Verify Google Sheets sync fields and retry queues for Verve Logistics.',
    clientId: 'cli-2',
    clientName: 'Verve Logistics',
    projectId: 'prj-2',
    projectName: 'Client Portal Onboarding Sync',
    department: 'Platform Ops',
    teamLeadId: 'tl-2',
    teamLeadName: 'Siddharth Rao',
    assignedEmployee: 'Meera Iyer',
    priority: 'High',
    startDate: '2026-12-02',
    dueDate: '2026-12-05',
    createdAt: '2026-12-02T09:00:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [{ id: 'tl-34', text: 'Approved internally by Siddharth Rao.', timestamp: 'Dec 05, 2026 · 3:30 PM' }],
  },
  {
    id: 'TSK-1035',
    title: 'Provision Verve staging portal accounts',
    description: 'Verify temporary login credential email templates in staging.',
    clientId: 'cli-2',
    clientName: 'Verve Logistics',
    projectId: 'prj-2',
    projectName: 'Client Portal Onboarding Sync',
    department: 'Platform Ops',
    teamLeadId: 'tl-2',
    teamLeadName: 'Siddharth Rao',
    assignedEmployee: 'Meera Iyer',
    priority: 'Medium',
    startDate: '2026-10-14',
    dueDate: '2026-10-21',
    createdAt: '2026-10-14T11:00:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [{ id: 'tl-35', text: 'Completed and verified.', timestamp: 'Oct 21, 2026 · 4:15 PM' }],
  },
  {
    id: 'TSK-1036',
    title: 'Compile November attendance & WFH audit',
    description: 'Reconcile GPS check-in logs and WFH approvals for November payroll.',
    clientId: null,
    clientName: null,
    projectId: 'prj-4',
    projectName: 'Annual Finance & Invoice Audit',
    department: 'People Ops',
    teamLeadId: 'tl-6',
    teamLeadName: 'Priya Menon',
    assignedEmployee: 'Devika Sengupta',
    priority: 'Medium',
    startDate: '2026-11-24',
    dueDate: '2026-11-29',
    createdAt: '2026-11-24T09:00:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [{ id: 'tl-36', text: 'Completed and exported to PDF/Excel.', timestamp: 'Nov 29, 2026 · 5:00 PM' }],
  },
  {
    id: 'TSK-1037',
    title: 'Optimize Harbor Health blog schema markup',
    description: 'Deploy structured FAQ schema across medical service pages.',
    clientId: 'cli-3',
    clientName: 'Harbor Health',
    projectId: 'prj-3',
    projectName: 'SEO & Growth Retainer',
    department: 'Growth Marketing',
    teamLeadId: 'tl-3',
    teamLeadName: 'Ananya Sharma',
    assignedEmployee: 'Rohan Desai',
    priority: 'Medium',
    startDate: '2026-09-08',
    dueDate: '2026-09-16',
    createdAt: '2026-09-08T10:00:00Z',
    status: 'Completed',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [{ id: 'tl-37', text: 'Client approved SEO updates.', timestamp: 'Sep 16, 2026 · 2:00 PM' }],
  },
  {
    id: 'TSK-1038',
    title: 'Prepare Apex FinServe discovery brief',
    description: 'Summarize stakeholder goals and onboarding milestones for Q1 funnel.',
    clientId: 'cli-4',
    clientName: 'Apex FinServe',
    projectId: 'prj-6',
    projectName: 'Q1 Lead Funnel Setup',
    department: 'Sales & BD',
    teamLeadId: 'tl-5',
    teamLeadName: 'Neha Verma',
    assignedEmployee: 'Arjun Kapoor',
    priority: 'Medium',
    startDate: '2026-12-03',
    dueDate: '2026-12-09',
    createdAt: '2026-12-03T09:15:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [{ id: 'tl-38', text: 'Approved by Neha Verma.', timestamp: 'Dec 09, 2026 · 1:45 PM' }],
  },
  {
    id: 'TSK-1039',
    title: 'Review Q3 creative retainer deliverables',
    description: 'Archive approved Q3 visual deliverables across brand retainers.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedEmployee: 'Karan Nair',
    priority: 'Low',
    startDate: '2026-08-10',
    dueDate: '2026-08-19',
    createdAt: '2026-08-10T09:00:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [{ id: 'tl-39', text: 'Completed and archived.', timestamp: 'Aug 19, 2026 · 4:00 PM' }],
  },
  {
    id: 'TSK-1040',
    title: 'Document Dec Week 3 campaign QA checklist',
    description: 'Verify final social export ratios and UTM links before scheduling.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedEmployee: 'Karan Nair',
    priority: 'Medium',
    startDate: '2026-12-14',
    dueDate: '2026-12-16',
    createdAt: '2026-12-14T09:30:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [{ id: 'tl-40', text: 'Completed and verified by Riya Kulkarni.', timestamp: 'Dec 16, 2026 · 3:15 PM' }],
  },
  {
    id: 'TSK-1051',
    title: 'Submit Northstar festive carousel variants',
    description: 'Finalize 4 social carousel aspect ratios and submit deliverables for Team Lead review.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedEmployee: 'Karan Nair',
    priority: 'High',
    startDate: '2026-12-16',
    dueDate: '2026-12-20',
    createdAt: '2026-12-16T10:00:00Z',
    status: 'Submitted',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [
      { id: 'del-51', name: 'festive-carousel-variants.zip', submittedBy: 'Karan Nair', date: 'Dec 18, 2026' },
    ],
    reviewHistory: [],
    timeline: [
      { id: 'tl-51a', text: 'Task assigned to Karan Nair (Brand Studio).', timestamp: 'Dec 16, 2026 · 10:15 AM' },
      { id: 'tl-51b', text: 'Karan Nair submitted festive-carousel-variants.zip for review.', timestamp: 'Dec 18, 2026 · 11:45 AM' },
    ],
  },
  {
    id: 'TSK-1052',
    title: 'Approve Q4 Holiday Lookbook creative direction brief',
    description: 'Review studio prop checklist and finalize talent call sheet with Creative Team Lead.',
    instructions:
      'Audit all shot-list dependencies, confirm external prop vendor dates, and attach signed call sheet.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-5',
    projectName: 'Holiday Lookbook Launch',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedBy: 'Aarav Mehta (Super Admin)',
    assignedEmployee: 'Riya Kulkarni',
    priority: 'High',
    progress: 65,
    startDate: '2026-12-17',
    dueDate: '2026-12-21',
    createdAt: '2026-12-17T09:15:00Z',
    status: 'In Progress',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-52', name: 'lookbook-budget-allocation.pdf', size: '540 KB' },
    ],
    deliverables: [],
    reviewHistory: [],
    timeline: [
      { id: 'tl-52a', text: 'Task assigned directly by Aarav Mehta (Super Admin) to Riya Kulkarni.', timestamp: 'Dec 17, 2026 · 09:15 AM' },
      { id: 'tl-52b', text: 'Riya Kulkarni started task and updated progress to 65%.', timestamp: 'Dec 17, 2026 · 11:30 AM' },
    ],
  },
  {
    id: 'TSK-1053',
    title: 'Finalize January brand photography moodboard',
    description: 'Curate visual tone references and lighting presets for Northstar Retail Q1 campaign.',
    instructions:
      'Include 3 distinct moodboard themes with color swatches and camera lens guidance before submitting for leadership sign-off.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedBy: 'Kavya Nair (Admin)',
    assignedEmployee: 'Riya Kulkarni',
    priority: 'High',
    progress: 0,
    startDate: '2026-12-18',
    dueDate: '2026-12-18',
    createdAt: '2026-12-18T08:30:00Z',
    status: 'Pending',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-53', name: 'northstar-q1-theme-notes.pdf', size: '410 KB' },
    ],
    deliverables: [],
    reviewHistory: [],
    timeline: [
      { id: 'tl-53a', text: 'Task created by Kavya Nair (Admin) and assigned to Riya Kulkarni.', timestamp: 'Dec 18, 2026 · 08:30 AM' },
    ],
  },
  {
    id: 'TSK-1054',
    title: 'Revise December Creative Studio SOP deck',
    description: 'Update deliverable handoff SLA timings and quality checklist sections per leadership review.',
    instructions:
      'Update slide 4 turnaround table and incorporate reviewer notes on asset naming standards.',
    clientId: null,
    clientName: null,
    projectId: 'prj-4',
    projectName: 'Annual Finance & Invoice Audit',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedBy: 'Aarav Mehta (Super Admin)',
    assignedEmployee: 'Riya Kulkarni',
    priority: 'Medium',
    progress: 70,
    startDate: '2026-12-12',
    dueDate: '2026-12-16',
    createdAt: '2026-12-12T10:00:00Z',
    status: 'Changes Requested',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-54', name: 'creative-sop-guidelines-v1.pdf', size: '780 KB' },
    ],
    deliverables: [
      { id: 'del-54', name: 'creative-studio-sop-v2.pdf', submittedBy: 'Riya Kulkarni', date: 'Dec 15, 2026' },
    ],
    reviewHistory: [
      {
        id: 'rev-54',
        reviewer: 'Aarav Mehta (Super Admin)',
        decision: 'Changes Requested',
        note: 'Please clarify 24-hour revision turnaround on Slide 4 and add client sign-off escalation contact.',
        timestamp: 'Dec 16, 2026 · 04:10 PM',
      },
    ],
    timeline: [
      { id: 'tl-54a', text: 'Task assigned by Aarav Mehta (Super Admin) to Riya Kulkarni.', timestamp: 'Dec 12, 2026 · 10:00 AM' },
      { id: 'tl-54b', text: 'Riya Kulkarni submitted creative-studio-sop-v2.pdf.', timestamp: 'Dec 15, 2026 · 03:20 PM' },
      { id: 'tl-54c', text: 'Aarav Mehta (Super Admin) requested revisions.', timestamp: 'Dec 16, 2026 · 04:10 PM' },
    ],
  },
  {
    id: 'TSK-1055',
    title: 'Publish Brand Studio Q4 visual asset audit',
    description: 'Audit approved Q4 brand banners, vector sources, and client typography licensing logs.',
    instructions: 'Archive verified source bundles and confirm zero unlicensed font dependencies.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedBy: 'Aarav Mehta (Super Admin)',
    assignedEmployee: 'Riya Kulkarni',
    priority: 'Low',
    progress: 100,
    startDate: '2026-12-07',
    dueDate: '2026-12-12',
    createdAt: '2026-12-07T09:00:00Z',
    status: 'Completed',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [
      { id: 'del-55', name: 'q4-visual-asset-audit.pdf', submittedBy: 'Riya Kulkarni', date: 'Dec 11, 2026' },
    ],
    reviewHistory: [
      {
        id: 'rev-55',
        reviewer: 'Aarav Mehta (Super Admin)',
        decision: 'Approved',
        note: 'Licensing logs verified. Approved and marked Completed.',
        timestamp: 'Dec 12, 2026 · 11:25 AM',
      },
    ],
    timeline: [
      { id: 'tl-55a', text: 'Task assigned by Aarav Mehta (Super Admin) to Riya Kulkarni.', timestamp: 'Dec 07, 2026 · 09:00 AM' },
      { id: 'tl-55b', text: 'Submitted deliverable approved by Super Admin; marked Completed.', timestamp: 'Dec 12, 2026 · 11:25 AM' },
    ],
  },
  {
    id: 'TSK-1056',
    title: 'Deliver Winter Lookbook digital banner resize pack',
    description:
      'Adapt approved lookbook hero layouts into web leaderboard, mobile header, and newsletter dimensions.',
    instructions:
      'Export crisp 2x retina PNGs plus Figma source link preserving 24px safe text margins on mobile crops.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-5',
    projectName: 'Holiday Lookbook Launch',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedBy: 'Aarav Mehta (Super Admin)',
    assignedEmployee: 'Karan Nair',
    priority: 'Medium',
    progress: 100,
    startDate: '2026-12-13',
    dueDate: '2026-12-20',
    createdAt: '2026-12-13T10:00:00Z',
    status: 'Internal Review',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-56', name: 'banner-dimension-matrix.pdf', size: '380 KB' },
    ],
    deliverables: [
      {
        id: 'del-56a',
        version: 'v1',
        name: 'lookbook-banners-v1.zip',
        size: '4.1 MB',
        submittedBy: 'Karan Nair',
        date: 'Dec 15, 2026',
      },
      {
        id: 'del-56b',
        version: 'v2',
        name: 'lookbook-banners-v2-fixed.zip',
        size: '4.4 MB',
        link: 'https://www.figma.com/file/biztask-demo/lookbook-banners-v2',
        submittedBy: 'Karan Nair',
        date: 'Dec 18, 2026',
      },
    ],
    reviewHistory: [
      {
        id: 'rev-56a',
        version: 'v1',
        reviewer: 'Riya Kulkarni (Team Lead)',
        decision: 'Changes Requested',
        note: 'Newsletter header cropped tagline at 375px width. Please widen left padding and re-export.',
        timestamp: 'Dec 16, 2026 · 10:40 AM',
      },
    ],
    submissionVersions: [
      {
        id: 'subv-56-1',
        versionNumber: 1,
        versionLabel: 'v1',
        employeeName: 'Karan Nair',
        submittedAt: 'Dec 15, 2026 · 04:20 PM',
        submittedDate: '2026-12-15',
        submissionNotes: 'Initial multi-channel banner pack exported across web and mobile presets.',
        completedWorkDescription: 'Exported leaderboard, mobile banner, and newsletter graphics.',
        deliverables: [
          {
            id: 'del-56a',
            name: 'lookbook-banners-v1.zip',
            size: '4.1 MB',
            submittedBy: 'Karan Nair',
            date: 'Dec 15, 2026',
          },
        ],
        outcome: 'Changes Requested',
        reviewer: 'Riya Kulkarni (Team Lead)',
        reviewedAt: 'Dec 16, 2026 · 10:40 AM',
        feedback: 'Newsletter header cropped tagline at 375px width. Please widen left padding and re-export.',
      },
      {
        id: 'subv-56-2',
        versionNumber: 2,
        versionLabel: 'v2',
        employeeName: 'Karan Nair',
        submittedAt: 'Dec 18, 2026 · 09:55 AM',
        submittedDate: '2026-12-18',
        submissionNotes:
          'Added +24px horizontal safe-area margin on newsletter header and updated Figma master frame.',
        completedWorkDescription:
          'Re-exported 2x PNG assets and validated layout at 375px mobile width.',
        deliverables: [
          {
            id: 'del-56b',
            name: 'lookbook-banners-v2-fixed.zip',
            size: '4.4 MB',
            link: 'https://www.figma.com/file/biztask-demo/lookbook-banners-v2',
            submittedBy: 'Karan Nair',
            date: 'Dec 18, 2026',
          },
        ],
        outcome: 'Pending Internal Review',
        reviewer: 'Riya Kulkarni',
        reviewedAt: null,
        feedback: '',
      },
    ],
    timeline: [
      { id: 'tl-56a', text: 'Task assigned to Karan Nair (Brand Studio).', timestamp: 'Dec 13, 2026 · 10:15 AM' },
      { id: 'tl-56b', text: 'Karan Nair submitted v1 (lookbook-banners-v1.zip).', timestamp: 'Dec 15, 2026 · 04:20 PM' },
      { id: 'tl-56c', text: 'Riya Kulkarni requested revisions on v1 (375px safe padding).', timestamp: 'Dec 16, 2026 · 10:40 AM' },
      { id: 'tl-56d', text: 'Karan Nair resubmitted v2 (lookbook-banners-v2-fixed.zip) for Internal Review.', timestamp: 'Dec 18, 2026 · 09:55 AM' },
    ],
  },
  {
    id: 'TSK-1057',
    title: 'Design Northstar January store window poster kit',
    description:
      'Create print-ready A1 and digital store display poster layouts for Northstar Flagship Q1 launch.',
    instructions: 'Include CMYK bleed marks and clean typography hierarchy for retail storefront.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedBy: 'Kavya Nair (Admin)',
    assignedEmployee: 'Karan Nair',
    priority: 'Low',
    progress: 65,
    startDate: '2026-12-14',
    dueDate: '2026-12-24',
    createdAt: '2026-12-14T11:00:00Z',
    status: 'Changes Requested',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-57', name: 'storefront-print-specs.pdf', size: '490 KB' },
    ],
    deliverables: [
      {
        id: 'del-57a',
        version: 'v1',
        name: 'january-window-posters-v1.pdf',
        size: '6.8 MB',
        submittedBy: 'Karan Nair',
        date: 'Dec 17, 2026',
      },
    ],
    reviewHistory: [
      {
        id: 'rev-57a',
        version: 'v1',
        reviewer: 'Riya Kulkarni (Team Lead)',
        decision: 'Changes Requested',
        note: 'Add 5mm outer bleed guides and darken CTA contrast strip at bottom right.',
        timestamp: 'Dec 17, 2026 · 05:30 PM',
      },
    ],
    submissionVersions: [
      {
        id: 'subv-57-1',
        versionNumber: 1,
        versionLabel: 'v1',
        employeeName: 'Karan Nair',
        submittedAt: 'Dec 17, 2026 · 02:10 PM',
        submittedDate: '2026-12-17',
        submissionNotes: 'Exported initial A1 print poster draft and digital display mockup.',
        completedWorkDescription: 'Built CMYK print layout and digital screen display frame.',
        deliverables: [
          {
            id: 'del-57a',
            name: 'january-window-posters-v1.pdf',
            size: '6.8 MB',
            submittedBy: 'Karan Nair',
            date: 'Dec 17, 2026',
          },
        ],
        outcome: 'Changes Requested',
        reviewer: 'Riya Kulkarni (Team Lead)',
        reviewedAt: 'Dec 17, 2026 · 05:30 PM',
        feedback: 'Add 5mm outer bleed guides and darken CTA contrast strip at bottom right.',
      },
    ],
    timeline: [
      { id: 'tl-57a', text: 'Task assigned to Karan Nair (Brand Studio).', timestamp: 'Dec 14, 2026 · 11:20 AM' },
      { id: 'tl-57b', text: 'Karan Nair submitted v1 (january-window-posters-v1.pdf).', timestamp: 'Dec 17, 2026 · 02:10 PM' },
      { id: 'tl-57c', text: 'Riya Kulkarni requested revisions on bleed marks & contrast.', timestamp: 'Dec 17, 2026 · 05:30 PM' },
    ],
  },
  {
    id: 'TSK-1058',
    title: 'Export Holiday Lookbook social reel cover frames',
    description:
      'Create 3 vertical 1080x1920 reel cover variations with consistent Northstar Retail holiday typography.',
    instructions: 'Follow Holiday Lookbook color palette and upload PNGs or Figma link for Team Lead review.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-5',
    projectName: 'Holiday Lookbook Launch',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedBy: 'Riya Kulkarni (Team Lead)',
    assignedEmployee: 'Karan Nair',
    priority: 'High',
    progress: 55,
    startDate: '2026-12-17',
    dueDate: '2026-12-19',
    createdAt: '2026-12-17T10:30:00Z',
    status: 'In Progress',
    clientApprovalRequired: true,
    clientChangesRequested: false,
    attachments: [
      { id: 'att-58', name: 'reel-cover-dimensions.pdf', size: '340 KB' },
    ],
    deliverables: [],
    reviewHistory: [],
    timeline: [
      { id: 'tl-58a', text: 'Assigned by Riya Kulkarni to Karan Nair (Brand Studio).', timestamp: 'Dec 17, 2026 · 10:30 AM' },
      { id: 'tl-58b', text: 'Karan Nair updated progress to 55%.', timestamp: 'Dec 18, 2026 · 09:45 AM' },
    ],
  },
  {
    id: 'TSK-1059',
    title: 'Create Q1 brand guideline refresh slides',
    description:
      'Prepare visual update slides summarizing updated spacing tokens and campaign templates for Q1.',
    instructions: 'Draft 6-slide Figma deck ready for internal creative review.',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    department: 'Creative & Content',
    teamLeadId: 'tl-1',
    teamLeadName: 'Riya Kulkarni',
    assignedBy: 'Riya Kulkarni (Team Lead)',
    assignedEmployee: 'Karan Nair',
    priority: 'Medium',
    progress: 0,
    startDate: '2026-12-18',
    dueDate: '2026-12-22',
    createdAt: '2026-12-18T11:15:00Z',
    status: 'Pending',
    clientApprovalRequired: false,
    clientChangesRequested: false,
    attachments: [],
    deliverables: [],
    reviewHistory: [],
    timeline: [
      { id: 'tl-59a', text: 'Assigned by Riya Kulkarni to Karan Nair (Brand Studio).', timestamp: 'Dec 18, 2026 · 11:15 AM' },
    ],
  },
];
