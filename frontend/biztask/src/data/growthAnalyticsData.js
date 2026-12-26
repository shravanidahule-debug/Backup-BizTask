/**
 * Shared Growth Analytics data & calculation helpers (Task 1.13).
 * Consumes existing shared `invoices`, `clients`, `leads`, `tasks`, and `projects`
 * records so Business Growth KPIs and visualizations remain internally consistent.
 *
 * IMPORTANT SECURITY NOTE:
 * Role permissions and client/team scoping below control frontend presentation only;
 * authoritative authorization and tenant isolation must be enforced by the backend API.
 */

import { CLIENT_PROJECTS_MOCK } from './clientManagementData';
import { computeFinanceKpis, FINANCE_REFERENCE_TODAY } from './invoicesFinanceData';
import { getMonthRange, getTodayDateStr } from '../utils/dateTime';

export const GROWTH_REFERENCE_TODAY = FINANCE_REFERENCE_TODAY;

export const GROWTH_DATE_RANGES = [
  { id: 'month', label: 'This Month (Dec 2026)' },
  { id: 'quarter', label: 'This Quarter (Q4 2026)' },
  { id: 'year', label: 'Full Year (2026)' },
  { id: 'custom', label: 'Custom Range' },
];

export const METRIC_CATEGORIES = [
  'Website Traffic',
  'Generated Leads',
  'Social Media Reach',
  'Engagement Rate',
  'Sales Conversions',
];

export const METRIC_UNITS = ['Visits', 'Leads', 'Impressions', 'Conversions', '% Rate'];

/**
 * Presentation-only portal permissions for Growth Analytics.
 */
export function getGrowthAnalyticsPermissions(
  role,
  authenticatedClientId = null,
  leadTeamIds = [],
) {
  const isClient = role === 'client';
  const isTeamLead = role === 'team_lead';
  const isAdmin = role === 'super_admin' || role === 'admin';

  return {
    canViewBusinessGrowth: !isClient,
    canAddMetrics: isAdmin || isTeamLead,
    canEditMetrics: isAdmin || isTeamLead,
    isClientPortal: isClient,
    isTeamLead,
    scopedClientId: isClient ? authenticatedClientId : null,
    scopedTeamIds: isTeamLead ? leadTeamIds : null,
  };
}

/**
 * Computes exact before-and-after growth:
 * - absoluteChange = current - baseline
 * - percentageGrowth = ((current - baseline) / |baseline|) * 100
 * - Returns null percentageGrowth when baseline === 0 (rendered as "Unavailable (0 baseline)")
 * - Uses percentage-point ("pp") deltas when `isRateMetric` or `unit === '% Rate'`
 */
export function calculateGrowthMetrics({ baselineValue, currentValue, unit, isRateMetric = false }) {
  const base = Number(baselineValue);
  const curr = Number(currentValue);
  const validBase = Number.isFinite(base) ? base : 0;
  const validCurr = Number.isFinite(curr) ? curr : 0;

  const absoluteChange = Math.round((validCurr - validBase) * 100) / 100;
  const rateMode = Boolean(isRateMetric || unit === '% Rate');

  let percentageGrowth = null;
  if (!rateMode && validBase !== 0) {
    percentageGrowth =
      Math.round(((validCurr - validBase) / Math.abs(validBase)) * 1000) / 10;
  }

  return {
    baselineValue: validBase,
    currentValue: validCurr,
    absoluteChange,
    percentageGrowth,
    isRateMetric: rateMode,
    direction:
      absoluteChange > 0 ? 'up' : absoluteChange < 0 ? 'down' : 'flat',
    absoluteFormatted: formatSignedValue(absoluteChange, unit, rateMode),
    percentageFormatted: rateMode
      ? `${absoluteChange >= 0 ? '+' : ''}${absoluteChange.toFixed(1)} pp`
      : percentageGrowth === null
        ? 'Unavailable (0 baseline)'
        : `${percentageGrowth >= 0 ? '+' : ''}${percentageGrowth}%`,
  };
}

export function formatSignedValue(val, unit = '', isRate = false) {
  const prefix = val > 0 ? '+' : '';
  if (isRate || unit === '% Rate') {
    return `${prefix}${val.toFixed(1)} pp`;
  }
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(val);
  return `${prefix}${formatted}${unit ? ` ${unit}` : ''}`;
}

export function formatMetricValue(val, unit = '') {
  const num = Number(val) || 0;
  if (unit === '% Rate') {
    return `${num}%`;
  }
  return `${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(num)}${unit ? ` ${unit}` : ''}`;
}

function getPeriodBounds(rangeId, customStart, customEnd) {
  const today = getTodayDateStr();
  const [y, m] = today.split('-').map(Number);

  if (rangeId === 'month') {
    const current = getMonthRange(today);
    const prevDate = new Date(Date.UTC(y, m - 2, 1));
    const py = prevDate.getUTCFullYear();
    const pm = prevDate.getUTCMonth() + 1;
    const prevDays = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const pmm = String(pm).padStart(2, '0');
    const fmt = (yy, mm) =>
      new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(Date.UTC(yy, mm - 1, 1)),
      );
    return {
      currentStart: current.startDate,
      currentEnd: current.endDate,
      prevStart: `${py}-${pmm}-01`,
      prevEnd: `${py}-${pmm}-${String(prevDays).padStart(2, '0')}`,
      periodLabel: `${fmt(y, m)} vs ${fmt(py, pm)}`,
    };
  }
  if (rangeId === 'quarter') {
    const q = Math.floor((m - 1) / 3) + 1;
    const qStartMonth = (q - 1) * 3 + 1;
    const qEndMonth = qStartMonth + 2;
    const qEndDays = new Date(Date.UTC(y, qEndMonth, 0)).getUTCDate();
    const prevQ = q === 1 ? 4 : q - 1;
    const prevY = q === 1 ? y - 1 : y;
    const prevQStartMonth = (prevQ - 1) * 3 + 1;
    const prevQEndMonth = prevQStartMonth + 2;
    const prevQEndDays = new Date(Date.UTC(prevY, prevQEndMonth, 0)).getUTCDate();
    return {
      currentStart: `${y}-${String(qStartMonth).padStart(2, '0')}-01`,
      currentEnd: `${y}-${String(qEndMonth).padStart(2, '0')}-${String(qEndDays).padStart(2, '0')}`,
      prevStart: `${prevY}-${String(prevQStartMonth).padStart(2, '0')}-01`,
      prevEnd: `${prevY}-${String(prevQEndMonth).padStart(2, '0')}-${String(prevQEndDays).padStart(2, '0')}`,
      periodLabel: `Q${q} ${y} vs Q${prevQ} ${prevY}`,
    };
  }
  if (rangeId === 'year') {
    return {
      currentStart: `${y}-01-01`,
      currentEnd: `${y}-12-31`,
      prevStart: `${y - 1}-01-01`,
      prevEnd: `${y - 1}-12-31`,
      periodLabel: `FY ${y} vs FY ${y - 1}`,
    };
  }

  // Custom date range
  const monthStart = getMonthRange(today).startDate;
  return {
    currentStart: customStart || monthStart,
    currentEnd: customEnd || today,
    prevStart: null,
    prevEnd: null,
    periodLabel: `${customStart || monthStart} to ${customEnd || today}`,
  };
}

function isInRange(dateStr, start, end) {
  if (!dateStr || !start || !end) return false;
  return dateStr >= start && dateStr <= end;
}

/**
 * Computes Business Growth KPI cards directly from live shared records:
 * invoices, clients, leads, tasks, and projects.
 */
export function computeBusinessGrowthKpis({
  invoices = [],
  clients = [],
  leads = [],
  tasks = [],
  projects = CLIENT_PROJECTS_MOCK,
  rangeId = 'month',
  customStart = '',
  customEnd = '',
}) {
  const bounds = getPeriodBounds(rangeId, customStart, customEnd);
  const { currentStart, currentEnd, prevStart, prevEnd } = bounds;

  // 1. Payments Received (from paymentHistory inside invoices)
  let currentPayments = 0;
  let prevPayments = 0;
  invoices.forEach((inv) => {
    if (inv.status === 'Draft' || inv.status === 'Cancelled') return;
    (inv.paymentHistory || []).forEach((pay) => {
      if (isInRange(pay.date, currentStart, currentEnd)) {
        currentPayments += Number(pay.amount) || 0;
      } else if (prevStart && isInRange(pay.date, prevStart, prevEnd)) {
        prevPayments += Number(pay.amount) || 0;
      }
    });
  });

  const paymentsGrowth =
    prevStart && prevPayments > 0
      ? Math.round(((currentPayments - prevPayments) / prevPayments) * 1000) / 10
      : null;

  // 2. New Client Acquisition & 3. Total Active Clients
  const newClientsCurrent = clients.filter((c) =>
    isInRange(c.onboardedDate, currentStart, currentEnd),
  ).length;
  const newClientsPrev = prevStart
    ? clients.filter((c) => isInRange(c.onboardedDate, prevStart, prevEnd)).length
    : null;
  const newClientGrowthPct =
    newClientsPrev !== null && newClientsPrev > 0
      ? Math.round(((newClientsCurrent - newClientsPrev) / newClientsPrev) * 1000) / 10
      : null;

  const activeClientsCount = clients.filter((c) => c.status === 'Active').length;

  // 4. Lead Conversion Rate (Converted / Total * 100) + percentage-point comparison
  const periodLeads = leads.filter((l) => isInRange(l.createdAt, currentStart, currentEnd));
  const leadScope = periodLeads.length > 0 ? periodLeads : leads;
  const convertedLeads = leadScope.filter((l) => l.stage === 'Converted').length;
  const leadConvRate =
    leadScope.length > 0 ? Math.round((convertedLeads / leadScope.length) * 1000) / 10 : 0;

  const prevLeads = prevStart
    ? leads.filter((l) => isInRange(l.createdAt, prevStart, prevEnd))
    : [];
  const prevLeadConvRate =
    prevLeads.length > 0
      ? Math.round(
          (prevLeads.filter((l) => l.stage === 'Converted').length / prevLeads.length) * 1000,
        ) / 10
      : null;
  const leadConvPp =
    prevLeadConvRate !== null ? Math.round((leadConvRate - prevLeadConvRate) * 10) / 10 : null;

  // 5. Task Completion Rate (Completed / Total * 100)
  const periodTasks = tasks.filter((t) =>
    isInRange((t.createdAt || '').slice(0, 10), currentStart, currentEnd),
  );
  const taskScope = periodTasks.length > 0 ? periodTasks : tasks;
  const completedTasksCount = taskScope.filter((t) => t.status === 'Completed').length;
  const taskCompRate =
    taskScope.length > 0
      ? Math.round((completedTasksCount / taskScope.length) * 1000) / 10
      : 0;

  // 6. Project Completion Rate
  const projectRecords = Array.isArray(projects) ? projects : CLIENT_PROJECTS_MOCK;
  const totalProjects = projectRecords.length;
  const avgProjectProgress =
    totalProjects > 0
      ? Math.round(
          (projectRecords.reduce((sum, p) => sum + (Number(p.progress) || 0), 0) / totalProjects) *
            10,
        ) / 10
      : 0;
  const completedProjects = projectRecords.filter((p) => p.status === 'Completed' || (Number(p.progress) >= 100 && Number(p.taskCount) > 0)).length;

  // 7. Outstanding Invoice Balances
  const financeKpis = computeFinanceKpis(invoices, GROWTH_REFERENCE_TODAY);

  return {
    periodLabel: bounds.periodLabel,
    payments: {
      value: currentPayments,
      previousValue: prevStart ? prevPayments : null,
      growthPct: paymentsGrowth,
    },
    newClients: {
      value: newClientsCurrent,
      previousValue: newClientsPrev,
      growthPct: newClientGrowthPct,
    },
    activeClients: {
      value: activeClientsCount,
      totalClients: clients.length,
    },
    leadConversion: {
      rate: leadConvRate,
      converted: convertedLeads,
      total: leadScope.length,
      ppDelta: leadConvPp,
    },
    taskCompletion: {
      rate: taskCompRate,
      completed: completedTasksCount,
      total: taskScope.length,
    },
    projectCompletion: {
      avgProgress: avgProjectProgress,
      completed: completedProjects,
      total: totalProjects,
    },
    outstandingBalance: {
      value: financeKpis.outstandingAmount,
      overdueValue: financeKpis.overdueAmount,
      overdueCount: financeKpis.overdueCount,
    },
  };
}

/**
 * Builds monthly / quarterly series for the single primary Business Growth Canvas chart
 * from shared invoices, clients, leads, tasks, and projects records.
 */
export function buildBusinessTrendSeries({
  invoices = [],
  clients = [],
  leads = [],
  tasks = [],
  metricId = 'payments',
  rangeId = 'quarter',
}) {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const key = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  let buckets;
  if (rangeId === 'month') {
    const last = new Date(year, month + 1, 0).getDate();
    buckets = Array.from({ length: Math.ceil(last / 7) }, (_, index) => {
      const first = index * 7 + 1;
      const end = Math.min(last, first + 6);
      return { label: `Wk ${index + 1}`, start: key(new Date(year, month, first)), end: key(new Date(year, month, end)) };
    });
  } else if (rangeId === 'year') {
    buckets = Array.from({ length: 4 }, (_, index) => {
      const firstMonth = index * 3;
      return { label: `Q${index + 1}`, start: key(new Date(year, firstMonth, 1)), end: key(new Date(year, firstMonth + 3, 0)) };
    });
  } else {
    buckets = Array.from({ length: 3 }, (_, index) => {
      const offset = index - 2;
      const bucketDate = new Date(year, month + offset, 1);
      return { label: new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric' }).format(bucketDate), start: key(bucketDate), end: key(new Date(bucketDate.getFullYear(), bucketDate.getMonth() + 1, 0)) };
    });
  }

  if (metricId === 'payments') {
    return buckets.map((b) => {
      let collected = 0;
      let invoiced = 0;
      invoices.forEach((inv) => {
        if (inv.status === 'Draft' || inv.status === 'Cancelled') return;
        if (isInRange(inv.issueDate, b.start, b.end)) {
          invoiced += Math.round((inv.totalAmount || 0) / 1000);
        }
        (inv.paymentHistory || []).forEach((p) => {
          if (isInRange(p.date, b.start, b.end)) {
            collected += Math.round((p.amount || 0) / 1000);
          }
        });
      });
      return { label: b.label, primary: invoiced, secondary: collected };
    });
  }

  if (metricId === 'clients') {
    return buckets.map((b) => {
      const acquired = clients.filter((c) => isInRange(c.onboardedDate, b.start, b.end)).length;
      const cumulative = clients.filter(
        (c) => c.onboardedDate && c.onboardedDate <= b.end && c.status === 'Active',
      ).length;
      return { label: b.label, primary: cumulative, secondary: acquired };
    });
  }

  if (metricId === 'leads') {
    return buckets.map((b) => {
      const created = leads.filter((l) => isInRange(l.createdAt, b.start, b.end)).length;
      const converted = leads.filter(
        (l) => isInRange(l.createdAt, b.start, b.end) && l.stage === 'Converted',
      ).length;
      return { label: b.label, primary: created, secondary: converted };
    });
  }

  // tasks-projects
  return buckets.map((b) => {
    const tTotal = tasks.filter((t) =>
      isInRange((t.createdAt || '').slice(0, 10), b.start, b.end),
    ).length;
    const tCompleted = tasks.filter(
      (t) =>
        isInRange((t.createdAt || '').slice(0, 10), b.start, b.end) && t.status === 'Completed',
    ).length;
    return { label: b.label, primary: tTotal, secondary: tCompleted };
  });
}

export function validateGrowthMetricForm(form) {
  const errors = {};
  if (!form.clientId) errors.clientId = 'Select a client.';
  if (!(form.metricName || '').trim()) errors.metricName = 'Metric name is required.';
  if (!METRIC_CATEGORIES.includes(form.category)) {
    errors.category = 'Select a metric category.';
  }
  if (!METRIC_UNITS.includes(form.unit)) {
    errors.unit = 'Select a valid measurement unit.';
  }
  if (form.baselineValue === '' || Number.isNaN(Number(form.baselineValue)) || Number(form.baselineValue) < 0) {
    errors.baselineValue = 'Baseline value must be 0 or greater.';
  }
  if (form.currentValue === '' || Number.isNaN(Number(form.currentValue)) || Number(form.currentValue) < 0) {
    errors.currentValue = 'Current value must be 0 or greater.';
  }
  if (!form.baselineStart || !form.baselineEnd) {
    errors.baselinePeriod = 'Baseline start and end dates are required.';
  } else if (form.baselineEnd < form.baselineStart) {
    errors.baselinePeriod = 'Baseline end date must be on or after start date.';
  }
  if (!form.currentStart || !form.currentEnd) {
    errors.currentPeriod = 'Current start and end dates are required.';
  } else if (form.currentEnd < form.currentStart) {
    errors.currentPeriod = 'Current end date must be on or after start date.';
  } else if (form.baselineEnd && form.currentStart < form.baselineStart) {
    errors.currentPeriod = 'Current period should follow the baseline measurement period.';
  }
  if (!(form.dataSource || '').trim()) {
    errors.dataSource = 'Specify the manual data source or reference.';
  }
  return errors;
}

export const INITIAL_CLIENT_GROWTH_METRICS = [
  {
    id: 'GRM-101',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    metricName: 'Qualified Website Visits',
    category: 'Website Traffic',
    unit: 'Visits',
    baselineValue: 18400,
    baselineStart: '2026-10-01',
    baselineEnd: '2026-10-31',
    baselinePeriodLabel: 'Oct 2026',
    currentValue: 29600,
    currentStart: '2026-11-18',
    currentEnd: '2026-12-18',
    currentPeriodLabel: 'Nov 18 – Dec 18, 2026',
    dataSource: 'Google Analytics Export (Manual Entry)',
    notes: 'Driven by Q4 carousel drops and store locator landing updates.',
    changeHistory: [
      { timestamp: 'Dec 17, 2026 · 04:00 PM', editor: 'Riya Kulkarni', summary: 'Recorded Q4 baseline vs current website visits.' },
    ],
  },
  {
    id: 'GRM-102',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-1',
    projectName: 'Q4 Brand Campaign Rollout',
    metricName: 'Campaign Conversion Rate',
    category: 'Sales Conversions',
    unit: '% Rate',
    baselineValue: 2.1,
    baselineStart: '2026-10-01',
    baselineEnd: '2026-10-31',
    baselinePeriodLabel: 'Oct 2026',
    currentValue: 3.4,
    currentStart: '2026-11-18',
    currentEnd: '2026-12-18',
    currentPeriodLabel: 'Nov 18 – Dec 18, 2026',
    dataSource: 'Shopify Storefront Report (Manual Entry)',
    notes: 'Checkout funnel conversion improved after holiday lookbook CTA changes.',
    changeHistory: [
      { timestamp: 'Dec 17, 2026 · 04:15 PM', editor: 'Riya Kulkarni', summary: 'Logged conversion rate comparison.' },
    ],
  },
  {
    id: 'GRM-103',
    clientId: 'cli-1',
    clientName: 'Northstar Retail',
    projectId: 'prj-5',
    projectName: 'Holiday Lookbook Launch',
    metricName: 'Instagram Reel Reach',
    category: 'Social Media Reach',
    unit: 'Impressions',
    baselineValue: 48000,
    baselineStart: '2026-11-01',
    baselineEnd: '2026-11-30',
    baselinePeriodLabel: 'Nov 2026',
    currentValue: 43200,
    currentStart: '2026-12-01',
    currentEnd: '2026-12-18',
    currentPeriodLabel: 'Dec 01 – Dec 18, 2026',
    dataSource: 'Meta Insights Export (Manual Entry)',
    notes: 'Partial December window; second holiday lookbook reel scheduled Dec 21.',
    changeHistory: [
      { timestamp: 'Dec 18, 2026 · 10:00 AM', editor: 'Riya Kulkarni', summary: 'Updated mid-month December reach.' },
    ],
  },
  {
    id: 'GRM-104',
    clientId: 'cli-3',
    clientName: 'Harbor Health',
    projectId: 'prj-3',
    projectName: 'SEO & Growth Retainer',
    metricName: 'Organic Patient Leads',
    category: 'Generated Leads',
    unit: 'Leads',
    baselineValue: 420,
    baselineStart: '2026-10-01',
    baselineEnd: '2026-10-31',
    baselinePeriodLabel: 'Oct 2026',
    currentValue: 695,
    currentStart: '2026-11-18',
    currentEnd: '2026-12-18',
    currentPeriodLabel: 'Nov 18 – Dec 18, 2026',
    dataSource: 'Clinic Booking Form Summary',
    notes: 'Local SEO clinic page optimization increased diagnostic appointment inquiries.',
    changeHistory: [
      { timestamp: 'Dec 16, 2026 · 03:30 PM', editor: 'Ananya Sharma', summary: 'Recorded December organic patient leads.' },
    ],
  },
  {
    id: 'GRM-105',
    clientId: 'cli-2',
    clientName: 'Verve Logistics',
    projectId: 'prj-2',
    projectName: 'Client Portal Onboarding Sync',
    metricName: 'Partner Inquiry Conversions',
    category: 'Generated Leads',
    unit: 'Leads',
    baselineValue: 0,
    baselineStart: '2026-11-01',
    baselineEnd: '2026-11-30',
    baselinePeriodLabel: 'Nov 2026',
    currentValue: 18,
    currentStart: '2026-12-01',
    currentEnd: '2026-12-18',
    currentPeriodLabel: 'Dec 01 – Dec 18, 2026',
    dataSource: 'Portal Intake Sync Log',
    notes: 'First month with tracked portal partner leads (0 baseline prior to onboarding).',
    changeHistory: [
      { timestamp: 'Dec 17, 2026 · 12:10 PM', editor: 'Siddharth Rao', summary: 'Created baseline record post-onboarding.' },
    ],
  },
];
