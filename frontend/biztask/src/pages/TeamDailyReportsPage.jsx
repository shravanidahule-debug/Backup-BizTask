import { useEffect, useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import {
  IconAttendance,
  IconCheckCircle,
  IconClose,
  IconFilter,
  IconLock,
  IconReviews,
  IconSearch,
} from '../components/icons/NavIcons';
import DailyReportDetailsDrawer from '../components/reviews/DailyReportDetailsDrawer';
import DailyReportsView from '../components/reviews/DailyReportsView';
import EmployeeDailyReportPage from './EmployeeDailyReportPage';
import { fetchDailyReportReviews, saveDailyReportReview } from '../services/reviewReportService';
import { getTodayDateStr } from '../utils/dateTime';
import {
  DAILY_REPORT_STATUSES,
} from '../data/reviewsReportsData';

function shiftWorkingDates(anchorDate, daysCount) {
  const dates = [];
  const [y, m, d] = anchorDate.split('-').map(Number);
  const cursor = new Date(Date.UTC(y, m - 1, d));
  for (let i = 0; i < daysCount; i += 1) {
    const dow = cursor.getUTCDay();
    if (dow !== 0) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return dates;
}

/**
 * Portal 03 — Team Lead Daily Reports Module (Task 3.7).
 * Monitors daily work reports submitted by authorized team members only,
 * keeps submission status separate from review status, preserves original
 * employee submissions read-only, and enforces checkout + 7 PM WhatsApp policy context.
 */
export default function TeamDailyReportsPage({
  user,
  teams = [],
  employees = [],
  tasks = [],
  attendanceRecords = {},
  reportReviewsMap = {},
  submittedReportsByKey = {},
  onSaveSubmittedReport,
  onAttendanceRecordsChange,
  onNavigate,
  onSaveReportReview,
  onLogActivity,
  apiToken = '',
  authToken = '',
}) {
  const leadEmployeeId = user?.linkedEmployeeId || '';
  const userTeamId = user?.teamId;
  const leadName = user?.name || 'Team Lead';

  const [reportDate, setReportDate] = useState(getTodayDateStr());
  const [dateRange, setDateRange] = useState('selected'); // 'selected' | '7d' | '30d'
  const [searchQuery, setSearchQuery] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [showOwnReportForm, setShowOwnReportForm] = useState(false);
  const [notice, setNotice] = useState(null);
  const [loadedReviewMap, setLoadedReviewMap] = useState({});
  const effectiveReviewMap = { ...reportReviewsMap, ...loadedReviewMap };

  useEffect(() => {
    if (!apiToken) return undefined;
    let cancelled = false;
    fetchDailyReportReviews(apiToken).then((reviews) => {
      if (cancelled) return;
      setLoadedReviewMap(Object.fromEntries(reviews.map((review) => [review.reportId, { reviewed: true, note: review.note }])));
    }).catch((error) => {
      if (!cancelled) setNotice(`Review & Report API error: ${error.message}`);
    });
    return () => { cancelled = true; };
  }, [apiToken]);

  const ledTeams = useMemo(() => {
    const owned = teams.filter((t) => t.teamLeadId === leadEmployeeId);
    if (owned.length > 0) return owned;
    return userTeamId ? teams.filter((t) => t.id === userTeamId) : [];
  }, [teams, leadEmployeeId, userTeamId]);

  const primaryTeam = useMemo(
    () => ledTeams.find((t) => t.status === 'Active') || ledTeams[0] || null,
    [ledTeams],
  );

  const authorizedTeamIds = useMemo(
    () => new Set(ledTeams.map((t) => t.id)),
    [ledTeams],
  );

  const teamMembers = useMemo(
    () =>
      employees.filter(
        (emp) =>
          (authorizedTeamIds.has(emp.teamId) || emp.reportingManagerId === leadEmployeeId) &&
          emp.fullName !== leadName,
      ),
    [employees, authorizedTeamIds, leadEmployeeId, leadName],
  );

  const scopedReports = useMemo(() => {
    const memberIds = new Set(teamMembers.map((employee) => employee.id));
    const targetDates =
      dateRange === 'selected'
        ? [reportDate]
        : shiftWorkingDates(reportDate, dateRange === '7d' ? 7 : 30);
    const allowedDates = new Set(targetDates);
    return Object.values(submittedReportsByKey)
      .filter((report) => memberIds.has(report.employeeId) && allowedDates.has(report.reportDate))
      .map((report) => ({
        ...report,
        id: report.id,
        reportStatus: report.status || report.reportStatus || 'Submitted',
        submissionTime: report.submittedAt?.slice(11, 16) || '',
        completedTaskCount: (report.completedTasks || []).length,
        relatedTasks: report.completedTasks || [],
        leadNotes: effectiveReviewMap[report.id]?.note || '',
      }))
      .sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
  }, [dateRange, reportDate, teamMembers, submittedReportsByKey, effectiveReviewMap]);

  const summaryMetrics = useMemo(() => {
    const expected = scopedReports.length;
    const submitted = scopedReports.filter((r) => r.reportStatus === 'Submitted').length;
    const pending = scopedReports.filter((r) => r.reportStatus === 'Pending').length;
    const missing = scopedReports.filter((r) => r.reportStatus === 'Missing').length;
    return { expected, submitted, pending, missing };
  }, [scopedReports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedReports.filter((rep) => {
      if (employeeFilter !== 'all' && rep.employeeId !== employeeFilter) return false;
      if (statusFilter !== 'all' && rep.reportStatus !== statusFilter) return false;
      if (q) {
        const hay = `${rep.employeeName} ${rep.employeeId} ${rep.teamName} ${rep.workInProgress}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedReports, employeeFilter, statusFilter, searchQuery]);

  const selectedReport = useMemo(
    () => scopedReports.find((r) => r.id === selectedReportId) || null,
    [scopedReports, selectedReportId],
  );

  const activeFilterCount = [
    employeeFilter !== 'all',
    statusFilter !== 'all',
    dateRange !== 'selected',
    reportDate !== getTodayDateStr(),
  ].filter(Boolean).length;

  const hasActiveFilters = searchQuery.trim() !== '' || activeFilterCount > 0;

  const clearFilters = () => {
    setSearchQuery('');
    setEmployeeFilter('all');
    setStatusFilter('all');
    setDateRange('selected');
    setReportDate(getTodayDateStr());
  };

  const handleSaveReviewNote = async (reportId, noteText) => {
    const target = scopedReports.find((r) => r.id === reportId);
    try {
      if (apiToken && target) {
        await saveDailyReportReview(apiToken, reportId, {
          employeeId: target.employeeId,
          reportDate: target.reportDate,
          reviewerName: leadName,
          note: noteText,
        });
      }
      onSaveReportReview?.(reportId, noteText);
      setLoadedReviewMap((prev) => ({ ...prev, [reportId]: { reviewed: true, note: noteText } }));
    } catch (error) {
      setNotice(`Review & Report API error: ${error.message}`);
      return;
    }
    onLogActivity?.({
      module: 'Reviews & Reports',
      moduleRouteId: 'daily-reports',
      activityType: 'Approval & Decision',
      actionDescription: `${leadName} reviewed daily report ${reportId}${target ? ` (${target.employeeName})` : ''}.`,
      relatedEntityId: reportId,
      outcome: 'Success',
    });
    setNotice(
      `Review feedback saved for ${target?.employeeName || reportId}. Original employee report remains unmodified.`,
    );
  };

  if (showOwnReportForm) {
    return (
      <div className="flex flex-col gap-[16px] min-w-0">
        <button
          type="button"
          onClick={() => setShowOwnReportForm(false)}
          className="inline-flex h-[38px] self-start items-center gap-2 rounded-[8px] border border-[#E4E1E0] bg-white px-4 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
        >
          Back to Team Reports
        </button>
        <EmployeeDailyReportPage
          user={user}
          authToken={authToken || apiToken}
          employees={employees}
          tasks={tasks}
          attendanceRecords={attendanceRecords}
          onAttendanceRecordsChange={onAttendanceRecordsChange}
          submittedReportsByKey={submittedReportsByKey}
          onSaveSubmittedReport={onSaveSubmittedReport}
          onNavigate={onNavigate}
          onLogActivity={onLogActivity}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* Header */}
      <section
        aria-label="Daily Reports header"
        className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
              Daily Reports
            </h2>
            {primaryTeam && (
              <span className="inline-flex items-center rounded-full bg-[#F5D66F]/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#292929]">
                {primaryTeam.name}
              </span>
            )}
          </div>
          <p className="mt-1 text-[12px] text-[#666662]">
            {primaryTeam ? `${primaryTeam.department} · ` : ''}
            Monitor daily work reports submitted by your team members and record review feedback.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowOwnReportForm(true)}
          className="inline-flex h-[38px] shrink-0 items-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors cursor-pointer self-start sm:self-auto"
        >
          <IconReviews className="w-[15px] h-[15px] text-[#F5D66F]" />
          <span>Submit Report</span>
        </button>
      </section>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-[14px] border border-[#C3DEC9] bg-[#D7E8DC]/55 px-4 py-2.5 text-[12px] text-[#1F4A2E]"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="hover:opacity-75 cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>
      )}

      {/* 4 Summary Cards */}
      <section
        aria-label="Daily report summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Expected Reports"
          value={summaryMetrics.expected}
          subtitle="Active working team records"
          tone="blue"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('all')}
        />
        <KpiCard
          title="Submitted"
          value={summaryMetrics.submitted}
          subtitle="Completed & eligible for checkout"
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('Submitted')}
        />
        <KpiCard
          title="Pending"
          value={summaryMetrics.pending}
          subtitle="Awaiting submission prior to cutoff"
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('Pending')}
        />
        <KpiCard
          title="Missing"
          value={summaryMetrics.missing}
          subtitle="Past 7:00 PM deadline without report"
          tone="rose"
          icon={<IconLock className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('Missing')}
        />
      </section>

      {/* 7 PM Reminder Policy Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E1E0] bg-[#E7DDC5]/40 px-4 py-2.5 text-[12px] text-[#3F3522]">
        <p>
          <strong className="font-semibold text-[#292929]">7:00 PM Reminder Policy:</strong>{' '}
          Automated in-app and email reminders are sent to active Employees and Team Leads at 7:00 PM IST.
        </p>
        <span className="rounded-full border border-[#D7CCB1] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#3F3522]">
          Active
        </span>
      </div>

      {/* Filters */}
      <section
        aria-label="Daily report filters"
        className="rounded-[14px] border border-[#E4E1E0] bg-white p-3.5 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-0">
            <IconSearch className="w-[15px] h-[15px] text-[#6E6E6B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search team employee or work progress..."
              aria-label="Search daily reports"
              className="h-[36px] w-full rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] pl-9 pr-3.5 text-[12px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowMobileFilters((p) => !p)}
            className="lg:hidden inline-flex h-[36px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer self-start sm:self-auto"
          >
            <IconFilter className="w-[14px] h-[14px]" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#292929] px-1 text-[10px] font-semibold text-[#F5D66F]">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        <div
          className={[
            showMobileFilters ? 'grid' : 'hidden lg:flex',
            'grid-cols-1 sm:grid-cols-2 lg:flex-wrap lg:items-center gap-2',
          ].join(' ')}
        >
          <div className="flex items-center gap-1.5">
            <label htmlFor="tl-dr-date" className="text-[11px] font-medium text-[#666662]">
              Date:
            </label>
            <input
              id="tl-dr-date"
              type="date"
              value={reportDate}
              max={getTodayDateStr()}
              onChange={(e) => setReportDate(e.target.value || getTodayDateStr())}
              className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929]"
            />
          </div>

          <select
            aria-label="Filter by date range"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="selected">Selected Date Only</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>

          <select
            aria-label="Filter by employee"
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Team Members</option>
            {teamMembers.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by report status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Report Statuses</option>
            {DAILY_REPORT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="h-[34px] rounded-[8px] border border-[#E4E1E0] bg-white px-3.5 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      </section>

      {/* Report Table + Mobile Cards */}
      <DailyReportsView
        reports={filteredReports}
        onSelectReport={(rep) => setSelectedReportId(rep.id)}
        showReviewStatus
        reviewMetaMap={effectiveReviewMap}
        actionLabel="Review Report"
      />

      {/* Review Drawer */}
      <DailyReportDetailsDrawer
        report={selectedReport}
        savedLeadNote={selectedReport ? effectiveReviewMap[selectedReport.id]?.note || '' : ''}
        onSaveLeadNote={handleSaveReviewNote}
        onClose={() => setSelectedReportId(null)}
      />
    </div>
  );
}
