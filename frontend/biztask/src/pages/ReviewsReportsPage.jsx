import { useEffect, useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import {
  IconAttendance,
  IconCheckCircle,
  IconClose,
  IconFilter,
  IconReviews,
  IconSearch,
  IconTasks,
  IconUpload,
} from '../components/icons/NavIcons';
import ClientFeedbackDrawer from '../components/reviews/ClientFeedbackDrawer';
import ClientFeedbackView from '../components/reviews/ClientFeedbackView';
import DailyReportDetailsDrawer from '../components/reviews/DailyReportDetailsDrawer';
import DailyReportsView from '../components/reviews/DailyReportsView';
import ReviewsExportModal from '../components/reviews/ReviewsExportModal';
import SubmissionDetailsDrawer from '../components/reviews/SubmissionDetailsDrawer';
import TaskReviewsView from '../components/reviews/TaskReviewsView';
import { EMPLOYEE_DEPARTMENTS } from '../data/employeeManagementData';
import { updateTask } from '../services/taskService';
import { downloadReviewReport, fetchDailyReportReviews, saveDailyReportReview } from '../services/reviewReportService';
import { fetchClientFeedback } from '../services/clientFeedbackService';
import { addDaysToDateStr, getTodayDateStr } from '../utils/dateTime';
import {
  applyTaskReviewDecision,
  buildTaskReviewRecords,
  DAILY_REPORT_STATUSES,
  FEEDBACK_OUTCOMES,
  REVIEW_STATUS_LABELS,
} from '../data/reviewsReportsData';

function formatTimestampNow() {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

/**
 * Super Admin Reviews & Reports Module (Task 1.11).
 * Task Reviews selected by default, synchronized with Task Management,
 * Employee/Attendance Daily Reports, and Client Feedback.
 */
export default function ReviewsReportsPage({
  role = 'super_admin',
  tasks,
  employees,
  teams,
  clients,
  attendanceRecords,
  submittedReportsByKey = {},
  currentUser,
  onTasksChange,
  apiToken = '',
}) {
  const actorRoleLabel =
    currentUser?.roleTitle || (role === 'admin' ? 'Admin' : 'Super Admin');
  const [activeTab, setActiveTab] = useState('task-reviews'); // Task Reviews default

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [reportDate, setReportDate] = useState(getTodayDateStr());
  const [dateRangeFilter, setDateRangeFilter] = useState('all'); // 'all' | '7d' | '30d'
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Drawers, modals & editable report lead notes
  const [selectedReviewTaskId, setSelectedReviewTaskId] = useState(null);
  const [selectedReportId, setSelectedReportId] = useState(null);
  const [selectedFeedbackId, setSelectedFeedbackId] = useState(null);
  const [leadNotesMap, setLeadNotesMap] = useState({});
  const [reviewApiError, setReviewApiError] = useState('');
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!apiToken) return undefined;
    let cancelled = false;
    fetchDailyReportReviews(apiToken).then((reviews) => {
      if (!cancelled) setLeadNotesMap(Object.fromEntries(reviews.map((review) => [review.reportId, review.note])));
    }).catch((error) => {
      if (!cancelled) setReviewApiError(error.message || 'Failed to load daily report reviews.');
    });
    return () => { cancelled = true; };
  }, [apiToken]);

  const allTaskReviews = useMemo(
    () => buildTaskReviewRecords(tasks, employees),
    [tasks, employees],
  );

  const allDailyReports = useMemo(() => Object.values(submittedReportsByKey)
    .filter((report) => report?.submittedAt)
    .map((report) => ({
      ...report,
      id: report.id,
      employeeId: report.employeeId,
      reportStatus: report.status || report.reportStatus || 'Submitted',
      submissionTime: report.submittedAt.slice(11, 16),
      completedTaskCount: (report.completedTasks || []).length,
      relatedTasks: report.completedTasks || [],
      leadNotes: leadNotesMap[report.id] || '',
    }))
    .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt))), [submittedReportsByKey, leadNotesMap]);

  const summaryMetrics = useMemo(() => {
    const pendingReviews = allTaskReviews.filter(
      (r) =>
        r.reviewStatus === 'Submitted' ||
        r.reviewStatus === 'Pending Internal Review' ||
        r.reviewStatus === 'Client Review',
    ).length;
    const approvedWork = allTaskReviews.filter(
      (r) => r.reviewStatus === 'Completed' || r.reviewStatus === 'Internally Approved',
    ).length;
    const changesRequested = allTaskReviews.filter(
      (r) => r.reviewStatus === 'Changes Requested',
    ).length;
    const dailyReportsSubmitted = allDailyReports.filter(
      (d) => d.reportStatus === 'Submitted',
    ).length;

    return {
      pendingReviews,
      approvedWork,
      changesRequested,
      dailyReportsSubmitted,
    };
  }, [allTaskReviews, allDailyReports]);

  const filteredTaskReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTaskReviews.filter((rev) => {
      if (departmentFilter !== 'all' && rev.department !== departmentFilter) return false;
      if (employeeFilter !== 'all') {
        const empObj = employees.find((e) => e.id === employeeFilter);
        if (empObj && !rev.employeeName.includes(empObj.fullName)) return false;
      }
      if (clientFilter !== 'all' && rev.clientId !== clientFilter) return false;
      if (statusFilter !== 'all' && rev.reviewStatus !== statusFilter) return false;
      const today = getTodayDateStr();
      if (dateRangeFilter === '7d' && rev.submittedDate < addDaysToDateStr(today, -6)) return false;
      if (dateRangeFilter === '30d' && rev.submittedDate < addDaysToDateStr(today, -29)) return false;

      if (q) {
        const hay = `${rev.taskId} ${rev.title} ${rev.projectName} ${rev.clientName} ${rev.employeeName} ${rev.reviewerName} ${rev.department}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allTaskReviews,
    departmentFilter,
    employeeFilter,
    employees,
    clientFilter,
    statusFilter,
    dateRangeFilter,
    searchQuery,
  ]);

  const filteredDailyReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allDailyReports.filter((rep) => {
      if (reportDate && rep.reportDate !== reportDate) return false;
      if (departmentFilter !== 'all' && rep.department !== departmentFilter) return false;
      if (employeeFilter !== 'all' && rep.employeeId !== employeeFilter) return false;
      if (statusFilter !== 'all' && rep.reportStatus !== statusFilter) return false;

      if (q) {
        const hay = `${rep.employeeName} ${rep.employeeId} ${rep.department} ${rep.teamName} ${rep.workInProgress}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allDailyReports, reportDate, departmentFilter, employeeFilter, statusFilter, searchQuery]);

  const [clientFeedbackList, setClientFeedbackList] = useState([]);

  useEffect(() => {
    if (!apiToken) {
      setClientFeedbackList([]);
      return undefined;
    }
    let cancelled = false;
    fetchClientFeedback(apiToken)
      .then((rows) => {
        if (!cancelled) setClientFeedbackList(rows);
      })
      .catch((err) => {
        if (!cancelled) setReviewApiError(err.message || 'Failed to load client feedback.');
      });
    return () => { cancelled = true; };
  }, [apiToken]);

  const filteredClientFeedback = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const today = getTodayDateStr();
    const sevenDaysAgo = addDaysToDateStr(today, -6);
    const thirtyDaysAgo = addDaysToDateStr(today, -29);
    return clientFeedbackList.filter((fb) => {
      const fbDate = fb.submittedDate || fb.feedbackDate || '';
      const outcome = fb.outcome || (fb.acknowledged ? 'Approved' : 'Pending');
      if (clientFilter !== 'all' && fb.clientId !== clientFilter) return false;
      if (statusFilter !== 'all' && outcome !== statusFilter) return false;
      if (dateRangeFilter === '7d' && fbDate < sevenDaysAgo) return false;
      if (dateRangeFilter === '30d' && fbDate < thirtyDaysAgo) return false;

      if (q) {
        const hay = `${fb.id} ${fb.clientName} ${fb.projectName} ${fb.taskId} ${fb.comment || fb.summary || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clientFeedbackList, clientFilter, statusFilter, dateRangeFilter, searchQuery]);

  const selectedReview = useMemo(
    () => allTaskReviews.find((r) => r.taskId === selectedReviewTaskId) || null,
    [allTaskReviews, selectedReviewTaskId],
  );
  const selectedReport = useMemo(
    () => allDailyReports.find((r) => r.id === selectedReportId) || null,
    [allDailyReports, selectedReportId],
  );
  const selectedFeedback = useMemo(
    () => clientFeedbackList.find((f) => f.id === selectedFeedbackId) || null,
    [clientFeedbackList, selectedFeedbackId],
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    departmentFilter !== 'all' ||
    employeeFilter !== 'all' ||
    clientFilter !== 'all' ||
    statusFilter !== 'all' ||
    dateRangeFilter !== 'all' ||
    reportDate !== getTodayDateStr();

  const activeFilterCount = [
    departmentFilter !== 'all',
    employeeFilter !== 'all',
    clientFilter !== 'all',
    statusFilter !== 'all',
    dateRangeFilter !== 'all',
    reportDate !== getTodayDateStr(),
  ].filter(Boolean).length;

  const clearFilters = () => {
    setSearchQuery('');
    setDepartmentFilter('all');
    setEmployeeFilter('all');
    setClientFilter('all');
    setStatusFilter('all');
    setDateRangeFilter('all');
    setReportDate(getTodayDateStr());
  };

  const handleTabSwitch = (nextTab) => {
    setActiveTab(nextTab);
    setStatusFilter('all');
  };

  const handleApplyReviewDecision = async (task, decisionType, comment) => {
    const result = applyTaskReviewDecision({
      task,
      decisionType,
      comment,
      reviewerName: currentUser?.name || 'Reviewer',
      reviewerRoleLabel: actorRoleLabel,
      timestampLabel: formatTimestampNow(),
    });
    if (result.error) {
      setNotice(result.error);
      return;
    }

    try {
      const savedTask = apiToken ? await updateTask(apiToken, task.id, result.updatedTask) : result.updatedTask;
      onTasksChange((prev) => prev.map((t) => (t.id === task.id ? savedTask : t)));
      setReviewApiError('');
    } catch (error) {
      setReviewApiError(error.message || 'Failed to save task review.');
      return;
    }

    setNotice(`Updated ${task.id} (${task.title}) -> ${result.nextStatus}.`);
  };

  const handleSaveDailyReportNote = async (reportId, noteText) => {
    const report = allDailyReports.find((item) => item.id === reportId);
    if (!report) return;
    try {
      if (apiToken) {
        await saveDailyReportReview(apiToken, reportId, {
          employeeId: report.employeeId,
          reportDate: report.reportDate,
          reviewerName: currentUser?.name || 'Reviewer',
          note: noteText,
        });
      }
      setLeadNotesMap((prev) => ({ ...prev, [reportId]: noteText }));
      setReviewApiError('');
    } catch (error) {
      setReviewApiError(error.message || 'Failed to save daily report review.');
    }
  };

  const handleExport = async (spec) => {
    if (!apiToken) throw new Error('Sign in again to download this report.');
    await downloadReviewReport(apiToken, {
      ...spec,
      viewDepartment: departmentFilter,
      viewEmployeeId: employeeFilter,
      viewClientId: clientFilter,
      viewStatus: statusFilter,
      viewDateRangeFilter: dateRangeFilter,
      viewSearch: searchQuery,
    });
    setNotice(`Downloaded ${spec.reportLabel} (${spec.startDate} to ${spec.endDate}).`);
  };

  const statusDropdownOptions =
    activeTab === 'task-reviews'
      ? REVIEW_STATUS_LABELS
      : activeTab === 'daily-reports'
        ? DAILY_REPORT_STATUSES
        : FEEDBACK_OUTCOMES;

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* Header */}
      <section
        aria-label="Reviews and Reports header"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Reviews & Reports
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            Monitor submitted deliverables, employee daily work reports, and client review outcomes.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsExportOpen(true)}
          className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors cursor-pointer self-start sm:self-auto"
        >
          <IconUpload className="w-[15px] h-[15px] text-[#F5D66F]" />
          <span>Export Report</span>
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
            className="text-[#1F4A2E] hover:opacity-75 cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>
      )}

      {reviewApiError && (
        <div role="alert" className="rounded-[14px] border border-[#E6B8B8] bg-[#FBE4E4] px-4 py-3 text-[12px] text-[#8E2A2A]">
          Review &amp; Report API error: {reviewApiError}
        </div>
      )}

      {/* 4 Summary Cards */}
      <section
        aria-label="Reviews and reports summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Pending Reviews"
          value={summaryMetrics.pendingReviews}
          subtitle="Submitted, internal & client review"
          tone="blue"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => {
            setActiveTab('task-reviews');
            setStatusFilter('all');
          }}
        />
        <KpiCard
          title="Approved Work"
          value={summaryMetrics.approvedWork}
          subtitle="Verified completed deliverables"
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => {
            setActiveTab('task-reviews');
            setStatusFilter('Completed');
          }}
        />
        <KpiCard
          title="Changes Requested"
          value={summaryMetrics.changesRequested}
          subtitle="Awaiting revision & resubmission"
          tone="orange"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => {
            setActiveTab('task-reviews');
            setStatusFilter('Changes Requested');
          }}
        />
        <KpiCard
          title="Daily Reports Submitted"
          value={summaryMetrics.dailyReportsSubmitted}
          subtitle={`Out of ${allDailyReports.length} active staff on date`}
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
          onClick={() => {
            setActiveTab('daily-reports');
            setStatusFilter('Submitted');
          }}
        />
      </section>

      {/* Tabs + Filters */}
      <section
        aria-label="Reviews tabs and filters"
        className="rounded-[14px] border border-[#E4E1E0] bg-white p-3.5 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Reviews and reports tabs"
            className="flex flex-wrap items-center gap-1.5"
          >
            {[
              { id: 'task-reviews', label: 'Task Reviews', count: allTaskReviews.length },
              { id: 'daily-reports', label: 'Daily Reports', count: allDailyReports.length },
              { id: 'client-feedback', label: 'Client Feedback', count: clientFeedbackList.length },
            ].map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTabSwitch(tab.id)}
                  className={[
                    'inline-flex h-[36px] items-center gap-1.5 rounded-[8px] border px-4 text-[12px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-[#292929] bg-[#292929] text-white'
                      : 'border-[#E4E1E0] bg-[#F8F8F6] text-[#52524E] hover:border-[#292929] hover:text-[#292929]',
                  ].join(' ')}
                >
                  <span>{tab.label}</span>
                  <span
                    className={[
                      'inline-flex h-4 min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-semibold',
                      active ? 'bg-[#F5D66F] text-[#292929]' : 'bg-[#E4E1E0] text-[#292929]',
                    ].join(' ')}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 lg:w-[360px]">
            <div className="relative flex-1 min-w-0">
              <IconSearch className="w-[15px] h-[15px] text-[#6E6E6B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks, employees, or client feedback..."
                aria-label="Search reviews and reports"
                className="h-[36px] w-full rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] pl-9 pr-3.5 text-[12px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowMobileFilters((p) => !p)}
              className="lg:hidden inline-flex h-[36px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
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
        </div>

        {/* Contextual Filter Bar */}
        <div
          className={[
            showMobileFilters ? 'grid' : 'hidden lg:flex',
            'grid-cols-1 sm:grid-cols-2 lg:flex-wrap lg:items-center gap-2 pt-1',
          ].join(' ')}
        >
          {activeTab !== 'client-feedback' && (
            <select
              aria-label="Filter by department"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
            >
              <option value="all">All Departments</option>
              {EMPLOYEE_DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          )}

          {activeTab !== 'client-feedback' && (
            <select
              aria-label="Filter by employee"
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
            >
              <option value="all">All Employees</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName}
                </option>
              ))}
            </select>
          )}

          {activeTab !== 'daily-reports' && (
            <select
              aria-label="Filter by client"
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
            >
              <option value="all">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.companyName}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Statuses</option>
            {statusDropdownOptions.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {activeTab === 'daily-reports' ? (
            <div className="flex items-center gap-1.5">
              <label htmlFor="rev-report-date" className="text-[11px] font-medium text-[#666662]">
                Date:
              </label>
              <input
                id="rev-report-date"
                type="date"
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value || getTodayDateStr())}
                className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929]"
              />
            </div>
          ) : (
            <select
              aria-label="Filter by date range"
              value={dateRangeFilter}
              onChange={(e) => setDateRangeFilter(e.target.value)}
              className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
            >
              <option value="all">All Dates</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="h-[36px] rounded-[8px] border border-[#E4E1E0] bg-white px-3.5 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      </section>

      {/* Active Tab Content */}
      {activeTab === 'task-reviews' && (
        <TaskReviewsView
          reviews={filteredTaskReviews}
          onSelectReview={(rev) => setSelectedReviewTaskId(rev.taskId)}
        />
      )}

      {activeTab === 'daily-reports' && (
        <DailyReportsView
          reports={filteredDailyReports}
          onSelectReport={(rep) => setSelectedReportId(rep.id)}
        />
      )}

      {activeTab === 'client-feedback' && (
        <ClientFeedbackView
          feedbackItems={filteredClientFeedback}
          onSelectFeedback={(fb) => setSelectedFeedbackId(fb.id)}
        />
      )}

      {/* Drawers & Export Modal */}
      <SubmissionDetailsDrawer
        review={selectedReview}
        authToken={apiToken}
        onClose={() => setSelectedReviewTaskId(null)}
        onApplyReviewDecision={handleApplyReviewDecision}
      />

      <DailyReportDetailsDrawer
        report={selectedReport}
        savedLeadNote={selectedReport ? leadNotesMap[selectedReport.id] : ''}
        onSaveLeadNote={handleSaveDailyReportNote}
        onClose={() => setSelectedReportId(null)}
      />

      <ClientFeedbackDrawer
        feedback={selectedFeedback}
        tasks={tasks}
        onClose={() => setSelectedFeedbackId(null)}
      />

      <ReviewsExportModal
        isOpen={isExportOpen}
        initialCategory={
          activeTab === 'daily-reports'
            ? 'daily-reports'
            : activeTab === 'client-feedback'
              ? 'client-feedback'
              : 'task-reviews'
        }
        employees={employees}
        teams={teams}
        onClose={() => setIsExportOpen(false)}
        onExport={handleExport}
      />
    </div>
  );
}
