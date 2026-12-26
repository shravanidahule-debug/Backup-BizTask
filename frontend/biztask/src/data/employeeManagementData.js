import { DEPARTMENTS } from './taskManagementData';

/**
 * Reusable employee, department, and team directory data.
 * Structured for shared consumption across Employee, Team, Task, and Attendance modules.
 *
 * IMPORTANT SECURITY NOTE:
 * Account protection and RBAC helpers here mirror backend rules for frontend UX only.
 * The backend API must enforce all permissions, credential generation, and email delivery.
 */

export const EMPLOYEE_DEPARTMENTS = DEPARTMENTS;

export const CREATABLE_EMPLOYEE_ROLES = ['Employee', 'Team Lead'];
export const DIRECTORY_ROLE_FILTERS = ['Employee', 'Team Lead', 'Admin', 'Super Admin'];
export const ACCOUNT_STATUSES = ['Active', 'Inactive'];

export const TEAMS = [
  { id: 'team-1', name: 'Brand Studio', department: 'Creative & Content' },
  { id: 'team-2', name: 'Content & Copy', department: 'Creative & Content' },
  { id: 'team-3', name: 'Core Platform', department: 'Platform Ops' },
  { id: 'team-4', name: 'Client Onboarding', department: 'Platform Ops' },
  { id: 'team-5', name: 'SEO & Growth', department: 'Growth Marketing' },
  { id: 'team-6', name: 'Accounts & Billing', department: 'Finance & Admin' },
  { id: 'team-7', name: 'Enterprise Sales', department: 'Sales & BD' },
  { id: 'team-8', name: 'HR & Operations', department: 'People Ops' },
];

export function getTeamsByDepartment(department) {
  return TEAMS.filter((team) => team.department === department);
}

export function getTeamLeadsByDepartment(department, employees) {
  return employees.filter(
    (emp) =>
      emp.department === department &&
      emp.role === 'Team Lead' &&
      emp.status === 'Active',
  );
}

export function isProtectedAccount(employee) {
  return employee?.role === 'Super Admin' || employee?.role === 'Admin';
}

/**
 * Enforces Section 2.1 & Section 10 rule:
 * Super Admin and Admin cannot delete, deactivate, or modify one another's accounts.
 */
export function canModifyEmployeeAccount(actorRole, targetEmployee, action) {
  if (!targetEmployee) return false;
  if (action === 'view') return true;

  const actorIsAdmin = actorRole === 'super_admin' || actorRole === 'admin';
  if (!actorIsAdmin) return false;

  if (isProtectedAccount(targetEmployee)) {
    return false;
  }

  return action === 'edit' || action === 'change-role' || action === 'toggle-status';
}

export function validateEmployeeForm(form, existingEmployees, editingId = null) {
  const errors = {};
  const trimmedName = (form.fullName || '').trim();
  const trimmedEmail = (form.email || '').trim().toLowerCase();
  const trimmedContact = (form.contactNumber || '').trim();
  const trimmedEmpId = (form.id || '').trim().toUpperCase();
  const trimmedDesignation = (form.designation || '').trim();

  if (!trimmedName) errors.fullName = 'Full name is required.';

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!trimmedEmail) {
    errors.email = 'Email address is required.';
  } else if (!emailRegex.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address.';
  } else if (
    existingEmployees.some(
      (emp) => emp.email.toLowerCase() === trimmedEmail && emp.id !== editingId,
    )
  ) {
    errors.email = 'An employee with this email already exists.';
  }

  const digitsOnly = trimmedContact.replace(/[\s\-()+]/g, '');
  if (!trimmedContact) {
    errors.contactNumber = 'Contact number is required.';
  } else if (!/^\d{10,15}$/.test(digitsOnly)) {
    errors.contactNumber = 'Enter a valid 10–15 digit contact number.';
  }

  if (!trimmedEmpId) {
    errors.id = 'Employee ID is required.';
  } else if (
    existingEmployees.some(
      (emp) => emp.id.toUpperCase() === trimmedEmpId && emp.id !== editingId,
    )
  ) {
    errors.id = 'This Employee ID is already assigned.';
  }

  if (!trimmedDesignation) errors.designation = 'Designation is required.';
  if (!form.department) errors.department = 'Department is required.';
  if (!CREATABLE_EMPLOYEE_ROLES.includes(form.role)) {
    errors.role = 'Role must be Employee or Team Lead.';
  }
  if (!form.teamId) errors.teamId = 'Team assignment is required.';
  if (!form.joiningDate) errors.joiningDate = 'Joining date is required.';

  return errors;
}

export function getCompletionRate(metrics) {
  if (!metrics || !metrics.totalAssigned) return 0;
  return Math.round((metrics.completed / metrics.totalAssigned) * 100);
}

export function buildInitials(name) {
  return (name || '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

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

function hashSeed(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function buildStatusPool(counts, seed) {
  const pool = [
    ...Array(counts.present).fill('present'),
    ...Array(counts.wfh).fill('wfh'),
    ...Array(counts.halfDay).fill('halfDay'),
    ...Array(counts.leave).fill('leave'),
    ...Array(counts.absent).fill('absent'),
  ];
  // Deterministic Fisher-Yates shuffle so non-present days distribute naturally
  let state = seed || 1;
  for (let i = pool.length - 1; i > 0; i -= 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool;
}

/**
 * Returns synchronized monthly attendance summary counts and daily calendar entries
 * for the given employee, year, and 0-based monthIndex.
 * For December 2026 (year=2026, monthIndex=11), uses the employee's exact `monthlyAttendance`
 * counts so the calendar dates match the Attendance summary cards 1-to-1.
 */
export function getEmployeeMonthAttendance(employee, year, monthIndex) {
  const monthLabel = `${MONTH_NAMES[monthIndex]} ${year}`;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const isCurrentDec2026 = year === 2026 && monthIndex === 11;
  const isFutureMonth = year > 2026 || (year === 2026 && monthIndex > 11);

  const loggedWeekdays = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dow = new Date(year, monthIndex, day).getDay();
    if (dow !== 0) {
      if (isCurrentDec2026 && day <= 18) {
        loggedWeekdays.push(day);
      } else if (!isCurrentDec2026 && !isFutureMonth) {
        loggedWeekdays.push(day);
      }
    }
  }

  let counts;
  if (isCurrentDec2026 && employee?.monthlyAttendance) {
    counts = {
      present: employee.monthlyAttendance.present || 0,
      wfh: employee.monthlyAttendance.wfh || 0,
      halfDay: employee.monthlyAttendance.halfDay || 0,
      leave: employee.monthlyAttendance.leave || 0,
      absent: employee.monthlyAttendance.absent || 0,
    };
  } else if (isFutureMonth) {
    counts = { present: 0, wfh: 0, halfDay: 0, leave: 0, absent: 0 };
  } else {
    const totalW = loggedWeekdays.length;
    const seed = hashSeed(`${employee?.id || 'EMP'}-${year}-${monthIndex}`);
    const isInactive = employee?.status === 'Inactive';
    const absent = isInactive ? 0 : seed % 7 === 0 ? 1 : 0;
    const leave = isInactive ? Math.min(totalW, 6) : seed % 3 === 0 ? 1 : 0;
    const halfDay = isInactive ? 0 : seed % 4 === 0 ? 1 : 0;
    const wfh = isInactive ? 0 : Math.min(3, (seed % 3) + 1);
    const present = Math.max(0, totalW - absent - leave - halfDay - wfh);
    counts = { present, wfh, halfDay, leave, absent };
  }

  const pool = buildStatusPool(
    counts,
    hashSeed(`${employee?.id || 'EMP'}-${year}-${monthIndex}`),
  );
  const statusByDay = new Map();
  loggedWeekdays.forEach((day, idx) => {
    if (idx < pool.length) {
      statusByDay.set(day, pool[idx]);
    }
  });

  const days = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dow = new Date(year, monthIndex, day).getDay();
    let status = 'upcoming';
    if (dow === 0) {
      status = 'weekly_off';
    } else if (statusByDay.has(day)) {
      status = statusByDay.get(day);
    }
    days.push({ day, status });
  }

  return {
    monthLabel,
    ...counts,
    days,
  };
}

export const INITIAL_EMPLOYEES = [
  {
    id: 'EMP-1001',
    fullName: 'Aarav Mehta',
    initials: 'AM',
    avatarUrl: null,
    email: 'aarav.mehta@bizleap.in',
    contactNumber: '+91 98201 11001',
    designation: 'Director of Operations',
    department: 'Platform Ops',
    teamId: 'team-3',
    teamName: 'Core Platform',
    role: 'Super Admin',
    reportingManagerId: null,
    reportingManagerName: 'Executive Board',
    joiningDate: '2024-01-15',
    status: 'Active',
    responsibilities: [
      'Oversee cross-department task orchestration and SLA compliance.',
      'Approve enterprise client onboarding and quarterly financial reviews.',
    ],
    taskMetrics: { totalAssigned: 14, completed: 12, pending: 2, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 13, absent: 0, leave: 0, halfDay: 0, wfh: 1 },
    recentActivity: [
      { id: 'ea-1', title: 'Assigned 4 tasks across departments', detail: 'Platform Ops & Creative queues updated', timestamp: 'Today · 10:30 AM' },
    ],
  },
  {
    id: 'EMP-1002',
    fullName: 'Kavya Nair',
    initials: 'KN',
    avatarUrl: null,
    email: 'kavya.nair@bizleap.in',
    contactNumber: '+91 98201 11002',
    designation: 'Operations Administrator',
    department: 'Finance & Admin',
    teamId: 'team-6',
    teamName: 'Accounts & Billing',
    role: 'Admin',
    reportingManagerId: null,
    reportingManagerName: 'Executive Board',
    joiningDate: '2024-03-04',
    status: 'Active',
    responsibilities: [
      'Manage client onboarding approvals and invoice billing cycles.',
      'Audit weekly attendance exports and compliance logs.',
    ],
    taskMetrics: { totalAssigned: 11, completed: 10, pending: 1, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 12, absent: 0, leave: 1, halfDay: 0, wfh: 1 },
    recentActivity: [
      { id: 'ea-2', title: 'Verified December client retainer batch', detail: 'Northstar Retail & Verve Logistics reconciled', timestamp: 'Yesterday · 4:40 PM' },
    ],
  },
  {
    id: 'EMP-1011',
    fullName: 'Riya Kulkarni',
    initials: 'RK',
    avatarUrl: null,
    email: 'riya.kulkarni@bizleap.in',
    contactNumber: '+91 98204 22111',
    designation: 'Creative Team Lead',
    department: 'Creative & Content',
    teamId: 'team-1',
    teamName: 'Brand Studio',
    role: 'Team Lead',
    reportingManagerId: 'EMP-1001',
    reportingManagerName: 'Aarav Mehta',
    joiningDate: '2024-06-10',
    status: 'Active',
    responsibilities: [
      'Assign creative deliverables and review brand campaign assets.',
      'Manage shared Content Calendar schedules across client retainers.',
    ],
    taskMetrics: { totalAssigned: 18, completed: 15, pending: 3, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 11, absent: 0, leave: 1, halfDay: 0, wfh: 2 },
    recentActivity: [
      { id: 'ea-3', title: 'Approved December Content Calendar creatives', detail: 'Forwarded TSK-1041 to Client Review', timestamp: 'Dec 17, 2026 · 4:15 PM' },
      { id: 'ea-4', title: 'Submitted daily team review', detail: 'Brand Studio sprint checkpoint', timestamp: 'Dec 18, 2026 · 12:10 PM' },
    ],
  },
  {
    id: 'EMP-1012',
    fullName: 'Siddharth Rao',
    initials: 'SR',
    avatarUrl: null,
    email: 'siddharth.rao@bizleap.in',
    contactNumber: '+91 98204 22112',
    designation: 'Platform Operations Lead',
    department: 'Platform Ops',
    teamId: 'team-4',
    teamName: 'Client Onboarding',
    role: 'Team Lead',
    reportingManagerId: 'EMP-1001',
    reportingManagerName: 'Aarav Mehta',
    joiningDate: '2024-07-01',
    status: 'Active',
    responsibilities: [
      'Coordinate client onboarding syncs and workspace provisioning.',
      'Review technical implementation deliverables before client handoff.',
    ],
    taskMetrics: { totalAssigned: 16, completed: 13, pending: 2, overdue: 1 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 10, absent: 0, leave: 0, halfDay: 1, wfh: 3 },
    recentActivity: [
      { id: 'ea-5', title: 'Reviewing TSK-1042 onboarding report', detail: 'Verve Logistics Google Form sync check', timestamp: 'Dec 16, 2026 · 5:25 PM' },
    ],
  },
  {
    id: 'EMP-1013',
    fullName: 'Ananya Sharma',
    initials: 'AS',
    avatarUrl: null,
    email: 'ananya.sharma@bizleap.in',
    contactNumber: '+91 98204 22113',
    designation: 'Growth Marketing Lead',
    department: 'Growth Marketing',
    teamId: 'team-5',
    teamName: 'SEO & Growth',
    role: 'Team Lead',
    reportingManagerId: 'EMP-1001',
    reportingManagerName: 'Aarav Mehta',
    joiningDate: '2024-08-19',
    status: 'Active',
    responsibilities: [
      'Lead SEO retainer execution and monthly growth reporting.',
      'Review client landing copy and conversion analytics.',
    ],
    taskMetrics: { totalAssigned: 15, completed: 12, pending: 2, overdue: 1 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 12, absent: 0, leave: 0, halfDay: 0, wfh: 2 },
    recentActivity: [
      { id: 'ea-6', title: 'Published Harbor Health growth summary', detail: 'TSK-1047 approved by client', timestamp: 'Dec 15, 2026 · 3:40 PM' },
    ],
  },
  {
    id: 'EMP-1014',
    fullName: 'Vikram Joshi',
    initials: 'VJ',
    avatarUrl: null,
    email: 'vikram.joshi@bizleap.in',
    contactNumber: '+91 98204 22114',
    designation: 'Finance Lead',
    department: 'Finance & Admin',
    teamId: 'team-6',
    teamName: 'Accounts & Billing',
    role: 'Team Lead',
    reportingManagerId: 'EMP-1002',
    reportingManagerName: 'Kavya Nair',
    joiningDate: '2024-09-02',
    status: 'Active',
    responsibilities: [
      'Track invoice statuses, payment reminders, and vendor reconciliations.',
      'Coordinate monthly financial closure with Super Admin.',
    ],
    taskMetrics: { totalAssigned: 12, completed: 10, pending: 2, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 13, absent: 0, leave: 0, halfDay: 1, wfh: 0 },
    recentActivity: [
      { id: 'ea-7', title: 'Flagged overdue invoice #BT-2041', detail: 'Assigned follow-up TSK-1044', timestamp: 'Dec 18, 2026 · 9:15 AM' },
    ],
  },
  {
    id: 'EMP-1015',
    fullName: 'Neha Verma',
    initials: 'NV',
    avatarUrl: null,
    email: 'neha.verma@bizleap.in',
    contactNumber: '+91 98204 22115',
    designation: 'Sales Pipeline Lead',
    department: 'Sales & BD',
    teamId: 'team-7',
    teamName: 'Enterprise Sales',
    role: 'Team Lead',
    reportingManagerId: 'EMP-1001',
    reportingManagerName: 'Aarav Mehta',
    joiningDate: '2024-10-14',
    status: 'Active',
    responsibilities: [
      'Oversee lead progression from New through Converted.',
      'Review proposal specs and client discovery schedules.',
    ],
    taskMetrics: { totalAssigned: 13, completed: 11, pending: 2, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 11, absent: 1, leave: 0, halfDay: 0, wfh: 2 },
    recentActivity: [
      { id: 'ea-8', title: 'Received TSK-1046 pipeline spec submission', detail: 'Submitted by Arjun Kapoor', timestamp: 'Dec 18, 2026 · 11:20 AM' },
    ],
  },
  {
    id: 'EMP-1016',
    fullName: 'Priya Menon',
    initials: 'PM',
    avatarUrl: null,
    email: 'priya.menon@bizleap.in',
    contactNumber: '+91 98204 22116',
    designation: 'People Operations Lead',
    department: 'People Ops',
    teamId: 'team-8',
    teamName: 'HR & Operations',
    role: 'Team Lead',
    reportingManagerId: 'EMP-1002',
    reportingManagerName: 'Kavya Nair',
    joiningDate: '2024-11-05',
    status: 'Active',
    responsibilities: [
      'Monitor daily attendance check-ins, leave approvals, and WFH logs.',
      'Coordinate weekly Excel & PDF attendance exports.',
    ],
    taskMetrics: { totalAssigned: 10, completed: 8, pending: 2, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 12, absent: 0, leave: 1, halfDay: 0, wfh: 1 },
    recentActivity: [
      { id: 'ea-9', title: 'Assigned weekly attendance export', detail: 'Delegated TSK-1043 to Devika Sengupta', timestamp: 'Dec 15, 2026 · 10:00 AM' },
    ],
  },
  {
    id: 'EMP-1021',
    fullName: 'Karan Nair',
    initials: 'KN',
    avatarUrl: null,
    email: 'karan.nair@bizleap.in',
    contactNumber: '+91 98205 33021',
    designation: 'Senior Visual Designer',
    department: 'Creative & Content',
    teamId: 'team-1',
    teamName: 'Brand Studio',
    role: 'Employee',
    reportingManagerId: 'EMP-1011',
    reportingManagerName: 'Riya Kulkarni',
    joiningDate: '2025-01-20',
    status: 'Active',
    responsibilities: [
      'Produce campaign visuals and social calendar creative assets.',
      'Submit daily work reports and deliverables for Team Lead review.',
    ],
    taskMetrics: { totalAssigned: 22, completed: 19, pending: 3, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 12, absent: 0, leave: 0, halfDay: 0, wfh: 2 },
    recentActivity: [
      { id: 'ea-10', title: 'Submitted december-creatives-pack.zip', detail: 'Task TSK-1041 deliverable uploaded', timestamp: 'Dec 17, 2026 · 2:40 PM' },
    ],
  },
  {
    id: 'EMP-1022',
    fullName: 'Meera Iyer',
    initials: 'MI',
    avatarUrl: null,
    email: 'meera.iyer@bizleap.in',
    contactNumber: '+91 98205 33022',
    designation: 'Onboarding Specialist',
    department: 'Platform Ops',
    teamId: 'team-4',
    teamName: 'Client Onboarding',
    role: 'Employee',
    reportingManagerId: 'EMP-1012',
    reportingManagerName: 'Siddharth Rao',
    joiningDate: '2025-02-10',
    status: 'Active',
    responsibilities: [
      'Validate incoming Google Form client onboarding submissions.',
      'Configure role audit retention settings and project access.',
    ],
    taskMetrics: { totalAssigned: 19, completed: 15, pending: 3, overdue: 1 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 10, absent: 0, leave: 1, halfDay: 1, wfh: 2 },
    recentActivity: [
      { id: 'ea-11', title: 'Submitted onboarding verification report', detail: 'Task TSK-1042 awaiting internal review', timestamp: 'Dec 16, 2026 · 5:20 PM' },
    ],
  },
  {
    id: 'EMP-1023',
    fullName: 'Devika Sengupta',
    initials: 'DS',
    avatarUrl: null,
    email: 'devika.sengupta@bizleap.in',
    contactNumber: '+91 98205 33023',
    designation: 'People Ops Analyst',
    department: 'People Ops',
    teamId: 'team-8',
    teamName: 'HR & Operations',
    role: 'Employee',
    reportingManagerId: 'EMP-1016',
    reportingManagerName: 'Priya Menon',
    joiningDate: '2025-03-17',
    status: 'Active',
    responsibilities: [
      'Prepare weekly attendance exports and leave balance reconciliations.',
      'Verify daily check-in GPS & photo compliance logs.',
    ],
    taskMetrics: { totalAssigned: 14, completed: 12, pending: 2, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 13, absent: 0, leave: 0, halfDay: 0, wfh: 1 },
    recentActivity: [
      { id: 'ea-12', title: 'Updated attendance export draft', detail: 'Working on TSK-1043', timestamp: 'Dec 18, 2026 · 11:00 AM' },
    ],
  },
  {
    id: 'EMP-1024',
    fullName: 'Rohan Desai',
    initials: 'RD',
    avatarUrl: null,
    email: 'rohan.desai@bizleap.in',
    contactNumber: '+91 98205 33024',
    designation: 'SEO & Content Strategist',
    department: 'Growth Marketing',
    teamId: 'team-5',
    teamName: 'SEO & Growth',
    role: 'Employee',
    reportingManagerId: 'EMP-1013',
    reportingManagerName: 'Ananya Sharma',
    joiningDate: '2025-04-07',
    status: 'Active',
    responsibilities: [
      'Draft SEO landing copy and client traffic growth summaries.',
      'Incorporate client review revisions prior to publishing.',
    ],
    taskMetrics: { totalAssigned: 17, completed: 13, pending: 3, overdue: 1 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 11, absent: 1, leave: 0, halfDay: 0, wfh: 2 },
    recentActivity: [
      { id: 'ea-13', title: 'Received Harbor Health copy feedback', detail: 'Revising section 3 for TSK-1045', timestamp: 'Dec 16, 2026 · 1:15 PM' },
    ],
  },
  {
    id: 'EMP-1025',
    fullName: 'Arjun Kapoor',
    initials: 'AK',
    avatarUrl: null,
    email: 'arjun.kapoor@bizleap.in',
    contactNumber: '+91 98205 33025',
    designation: 'Business Development Associate',
    department: 'Sales & BD',
    teamId: 'team-7',
    teamName: 'Enterprise Sales',
    role: 'Employee',
    reportingManagerId: 'EMP-1015',
    reportingManagerName: 'Neha Verma',
    joiningDate: '2025-05-12',
    status: 'Active',
    responsibilities: [
      'Maintain sales pipeline stages and prepare onboarding handoffs.',
      'Document lead qualification criteria for Q1 campaigns.',
    ],
    taskMetrics: { totalAssigned: 15, completed: 13, pending: 2, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 12, absent: 0, leave: 1, halfDay: 0, wfh: 1 },
    recentActivity: [
      { id: 'ea-14', title: 'Submitted q1-pipeline-stage-spec.pdf', detail: 'Task TSK-1046 submitted for review', timestamp: 'Dec 18, 2026 · 11:20 AM' },
    ],
  },
  {
    id: 'EMP-1026',
    fullName: 'Sneha Kulkarni',
    initials: 'SK',
    avatarUrl: null,
    email: 'sneha.kulkarni@bizleap.in',
    contactNumber: '+91 98205 33026',
    designation: 'Junior Accountant',
    department: 'Finance & Admin',
    teamId: 'team-6',
    teamName: 'Accounts & Billing',
    role: 'Employee',
    reportingManagerId: 'EMP-1014',
    reportingManagerName: 'Vikram Joshi',
    joiningDate: '2025-06-02',
    status: 'Inactive',
    responsibilities: [
      'Reconcile vendor payouts and draft monthly invoice schedules.',
    ],
    taskMetrics: { totalAssigned: 9, completed: 9, pending: 0, overdue: 0 },
    monthlyAttendance: { monthLabel: 'December 2026', present: 6, absent: 0, leave: 8, halfDay: 0, wfh: 0 },
    recentActivity: [
      { id: 'ea-15', title: 'Completed Q4 vendor payout schedule', detail: 'Account marked Inactive during sabbatical leave', timestamp: 'Dec 14, 2026 · 10:15 AM' },
    ],
  },
];
