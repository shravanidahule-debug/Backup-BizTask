import { useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import {
  IconCheckCircle,
  IconClients,
  IconClose,
  IconFilter,
  IconGrid,
  IconList,
  IconReviews,
  IconSearch,
  IconTasks,
} from '../components/icons/NavIcons';
import SubmissionDetailsDrawer from '../components/reviews/SubmissionDetailsDrawer';
import TaskReviewsView from '../components/reviews/TaskReviewsView';
import { updateTask } from '../services/taskService';
import { ATTENDANCE_REFERENCE_TODAY } from '../data/attendanceData';
import {
  applyTaskReviewDecision,
  getAuthorizedTeamReviews,
} from '../data/reviewsReportsData';

const PAGE_SIZE = 6;
const PRIORITY_WEIGHT = { High: 1, Medium: 2, Low: 3 };

const REVIEW_TABS = [
  { id: 'pending', label: 'Pending Review' },
  { id: 'approved', label: 'Approved' },
  { id: 'changes', label: 'Changes Requested' },
  { id: 'client-review', label: 'Client Review' },
  { id: 'all', label: 'All Submissions' },
];

function formatTimestampNow() {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

function getDaysBetween(fromStr, toStr) {
  if (!fromStr || !toStr) return 999;
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 999;
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

/**
 * Portal 03 — Team Lead Task Reviews Module (Task 3.5).
 * Displays only authorized employee submissions for the Team Lead's teams,
 * defaults to Pending Review, enforces workflow rules & written revision feedback,
 * preserves submission version history, and emits notification events on review decisions.
 */
export default function TeamTaskReviewsPage({
  user,
  teams = [],
  employees = [],
  tasks = [],
  clients = [],
  openReviewTaskIdSignal = null,
  onConsumeReviewTaskIdSignal = null,
  onTasksChange,
  onLogActivity,
  onEmitNotifications,
  apiToken = '',
}) {
  const leadEmployeeId = user?.linkedEmployeeId || '';
  const userTeamId = user?.teamId;
  const leadName = user?.name || 'Team Lead';

  const [activeTab, setActiveTab] = useState('pending'); // Pending Review selected by default
  const [viewMode, setViewMode] = useState('cards'); // 'cards' | 'list'
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [sortBy, setSortBy] = useState('submitted-desc');
  const [page, setPage] = useState(1);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [selectedReviewTaskId, setSelectedReviewTaskId] = useState(
    () => openReviewTaskIdSignal || null,
  );
  const [feedbackBanner, setFeedbackBanner] = useState(null);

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

  const teamEmployeeNames = useMemo(
    () => new Set(teamMembers.map((m) => m.fullName)),
    [teamMembers],
  );

  const authorizedReviews = useMemo(
    () =>
      getAuthorizedTeamReviews(tasks, {
        leadName,
        authorizedTeamIds,
        teamEmployeeNames,
        employees,
      }),
    [tasks, leadName, authorizedTeamIds, teamEmployeeNames, employees],
  );

  // Scoped project and client filter options derived from authorized team submissions
  const projectOptions = useMemo(() => {
    const map = new Map();
    authorizedReviews.forEach((rev) => {
      if (rev.projectId && !map.has(rev.projectId)) {
        map.set(rev.projectId, rev.projectName);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [authorizedReviews]);

  const clientOptions = useMemo(() => {
    const usedIds = new Set(authorizedReviews.map((r) => r.clientId).filter(Boolean));
    return clients.filter((c) => usedIds.has(c.id));
  }, [authorizedReviews, clients]);

  const kpiSummary = useMemo(() => {
    const pendingReview = authorizedReviews.filter(
      (r) => r.reviewStatus === 'Submitted' || r.reviewStatus === 'Pending Internal Review',
    ).length;
    const approved = authorizedReviews.filter(
      (r) => r.reviewStatus === 'Completed' || r.reviewStatus === 'Internally Approved',
    ).length;
    const changesRequested = authorizedReviews.filter(
      (r) => r.reviewStatus === 'Changes Requested',
    ).length;
    const clientReview = authorizedReviews.filter(
      (r) => r.reviewStatus === 'Client Review',
    ).length;

    return {
      pendingReview,
      approved,
      changesRequested,
      clientReview,
      all: authorizedReviews.length,
    };
  }, [authorizedReviews]);

  const tabCounts = useMemo(
    () => ({
      pending: kpiSummary.pendingReview,
      approved: kpiSummary.approved,
      changes: kpiSummary.changesRequested,
      'client-review': kpiSummary.clientReview,
      all: kpiSummary.all,
    }),
    [kpiSummary],
  );

  const filteredReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const matched = authorizedReviews.filter((rev) => {
      if (
        activeTab === 'pending' &&
        rev.reviewStatus !== 'Submitted' &&
        rev.reviewStatus !== 'Pending Internal Review'
      ) {
        return false;
      }
      if (
        activeTab === 'approved' &&
        rev.reviewStatus !== 'Completed' &&
        rev.reviewStatus !== 'Internally Approved'
      ) {
        return false;
      }
      if (activeTab === 'changes' && rev.reviewStatus !== 'Changes Requested') {
        return false;
      }
      if (activeTab === 'client-review' && rev.reviewStatus !== 'Client Review') {
        return false;
      }

      if (projectFilter !== 'all' && rev.projectId !== projectFilter) return false;
      if (clientFilter !== 'all' && rev.clientId !== clientFilter) return false;
      if (employeeFilter !== 'all' && rev.employeeName !== employeeFilter) return false;

      if (dateFilter === 'today' && rev.submittedDate !== ATTENDANCE_REFERENCE_TODAY) {
        return false;
      }
      if (dateFilter === '7d') {
        const diff = getDaysBetween(rev.submittedDate, ATTENDANCE_REFERENCE_TODAY);
        if (diff < 0 || diff > 7) return false;
      }
      if (dateFilter === '30d') {
        const diff = getDaysBetween(rev.submittedDate, ATTENDANCE_REFERENCE_TODAY);
        if (diff < 0 || diff > 30) return false;
      }

      if (q) {
        const hay = `${rev.taskId} ${rev.title} ${rev.employeeName} ${rev.projectName} ${rev.clientName} ${rev.latestVersionLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'submitted-desc') {
        return (b.submittedDate || '').localeCompare(a.submittedDate || '');
      }
      if (sortBy === 'submitted-asc') {
        return (a.submittedDate || '').localeCompare(b.submittedDate || '');
      }
      if (sortBy === 'priority-high') {
        return (PRIORITY_WEIGHT[a.priority] || 9) - (PRIORITY_WEIGHT[b.priority] || 9);
      }
      if (sortBy === 'priority-low') {
        return (PRIORITY_WEIGHT[b.priority] || 9) - (PRIORITY_WEIGHT[a.priority] || 9);
      }
      return 0;
    });
  }, [
    authorizedReviews,
    activeTab,
    projectFilter,
    clientFilter,
    employeeFilter,
    dateFilter,
    searchQuery,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredReviews.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedReviews = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredReviews.slice(start, start + PAGE_SIZE);
  }, [filteredReviews, safePage]);

  const selectedReview = useMemo(
    () => authorizedReviews.find((r) => r.taskId === selectedReviewTaskId) || null,
    [authorizedReviews, selectedReviewTaskId],
  );

  const activeFilterCount = [
    projectFilter !== 'all',
    clientFilter !== 'all',
    employeeFilter !== 'all',
    dateFilter !== 'all',
  ].filter(Boolean).length;

  const hasActiveFilters = searchQuery.trim() !== '' || activeFilterCount > 0;

  const resetFilters = () => {
    setSearchQuery('');
    setProjectFilter('all');
    setClientFilter('all');
    setEmployeeFilter('all');
    setDateFilter('all');
    setPage(1);
  };

  const handleCloseDrawer = () => {
    setSelectedReviewTaskId(null);
    if (openReviewTaskIdSignal && onConsumeReviewTaskIdSignal) {
      onConsumeReviewTaskIdSignal();
    }
  };

  const handleApplyReviewDecision = async (task, decisionType, comment) => {
    const result = applyTaskReviewDecision({
      task,
      decisionType,
      comment,
      reviewerName: leadName,
      reviewerRoleLabel: 'Team Lead',
      timestampLabel: formatTimestampNow(),
    });

    if (result.error) {
      setFeedbackBanner({ type: 'error', message: result.error });
      return;
    }

    try {
      if (apiToken) await updateTask(apiToken, task.id, result.updatedTask);
      onTasksChange((prev) => prev.map((t) => (t.id === task.id ? result.updatedTask : t)));
    } catch (error) {
      setFeedbackBanner({ type: 'error', message: error.message || 'Failed to save task review.' });
      return;
    }

    if (result.notificationEvents?.length && onEmitNotifications) {
      onEmitNotifications(result.notificationEvents);
    }

    onLogActivity?.({
      module: 'Reviews & Reports',
      moduleRouteId: 'reviews-reports',
      activityType: 'Approval & Decision',
      actionDescription: result.timelineText,
      relatedEntityId: task.id,
      outcome: decisionType === 'changes' ? 'Warning' : 'Success',
      previousValues: { status: task.status },
      updatedValues: { status: result.nextStatus },
    });

    setFeedbackBanner({
      type: 'success',
      message:
        decisionType === 'changes'
          ? `${task.id} returned to ${task.assignedEmployee} with revision feedback (Changes Requested). Notification queued.`
          : task.clientApprovalRequired
            ? `${task.id} approved internally and moved to Client Review (${task.clientName}). Notification queued.`
            : `${task.id} approved internally and marked Completed. Notification queued.`,
    });
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* 1. Heading */}
      <section
        aria-label="Team Lead Task Reviews header"
        className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
              Task Reviews
            </h2>
            {primaryTeam && (
              <span className="inline-flex items-center rounded-full bg-[#F5D66F]/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#292929]">
                {primaryTeam.name}
              </span>
            )}
          </div>
          <p className="mt-1 text-[12px] text-[#666662]">
            {primaryTeam ? `${primaryTeam.department} · ` : ''}
            Review submitted deliverables, inspect submission versions, request changes, or approve team work.
          </p>
        </div>

        <span className="self-start sm:self-auto shrink-0 whitespace-nowrap rounded-full border border-[#E4E1E0] bg-white px-3 py-1 text-[11px] font-medium text-[#52524E]">
          Reviewer: {leadName}
        </span>
      </section>

      {feedbackBanner && (
        <div
          role={feedbackBanner.type === 'error' ? 'alert' : 'status'}
          className={[
            'flex items-center justify-between gap-3 rounded-[14px] border px-4 py-2.5 text-[12px]',
            feedbackBanner.type === 'error'
              ? 'border-[#E9C1C1] bg-[#FBE4E4]/65 text-[#8E2A2A]'
              : 'border-[#C3DEC9] bg-[#D7E8DC]/55 text-[#1F4A2E]',
          ].join(' ')}
        >
          <span>{feedbackBanner.message}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Dismiss notification"
            className="hover:opacity-75 cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>
      )}

      {/* 2. Summary KPI Cards */}
      <section
        aria-label="Task review summary cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Pending Review"
          value={kpiSummary.pendingReview}
          subtitle="New & revised submissions awaiting decision"
          tone="yellow"
          icon={<IconReviews className="w-[18px] h-[18px]" />}
          onClick={() => {
            setActiveTab('pending');
            setPage(1);
          }}
        />
        <KpiCard
          title="Approved"
          value={kpiSummary.approved}
          subtitle="Completed & internally signed off"
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => {
            setActiveTab('approved');
            setPage(1);
          }}
        />
        <KpiCard
          title="Changes Requested"
          value={kpiSummary.changesRequested}
          subtitle="Returned to employee for revision"
          tone="orange"
          icon={<IconTasks className="w-[18px] h-[18px]" />}
          onClick={() => {
            setActiveTab('changes');
            setPage(1);
          }}
        />
        <KpiCard
          title="Client Review"
          value={kpiSummary.clientReview}
          subtitle="Awaiting client portal approval"
          tone="lavender"
          icon={<IconClients className="w-[18px] h-[18px]" />}
          onClick={() => {
            setActiveTab('client-review');
            setPage(1);
          }}
        />
      </section>

      {/* 3. Status Tabs, Search, Filters, Sorting & View Mode Toggle */}
      <section
        aria-label="Task review status tabs and filters"
        className="rounded-[14px] border border-[#E4E1E0] bg-white p-3.5 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Review status tabs"
            className="flex flex-wrap items-center gap-1.5"
          >
            {REVIEW_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setPage(1);
                  }}
                  className={[
                    'inline-flex h-[34px] items-center gap-1.5 rounded-[8px] border px-3.5 text-[12px] font-medium transition-colors cursor-pointer',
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
                    {tabCounts[tab.id] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-[240px] min-w-[180px]">
              <IconSearch className="w-[15px] h-[15px] text-[#6E6E6B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search employee or task..."
                aria-label="Search employee submissions"
                className="h-[36px] w-full rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] pl-9 pr-3.5 text-[12px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowMobileFilters((prev) => !prev)}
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

            <div
              role="group"
              aria-label="Submission layout toggle"
              className="inline-flex h-[36px] items-center rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] p-0.5"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'cards'}
                onClick={() => setViewMode('cards')}
                className={[
                  'inline-flex h-[30px] items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium transition-colors cursor-pointer',
                  viewMode === 'cards' ? 'bg-[#292929] text-white' : 'text-[#52524E] hover:text-[#292929]',
                ].join(' ')}
              >
                <IconGrid className="w-[14px] h-[14px]" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={[
                  'inline-flex h-[30px] items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium transition-colors cursor-pointer',
                  viewMode === 'list' ? 'bg-[#292929] text-white' : 'text-[#52524E] hover:text-[#292929]',
                ].join(' ')}
              >
                <IconList className="w-[14px] h-[14px]" />
                <span>List</span>
              </button>
            </div>
          </div>
        </div>

        {/* Filter & Sort Controls */}
        <div
          className={[
            showMobileFilters ? 'grid' : 'hidden lg:flex',
            'grid-cols-1 sm:grid-cols-2 lg:flex-wrap lg:items-center gap-2 pt-1',
          ].join(' ')}
        >
          <select
            aria-label="Filter by employee"
            value={employeeFilter}
            onChange={(e) => {
              setEmployeeFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Team Employees</option>
            {teamMembers.map((emp) => (
              <option key={emp.id} value={emp.fullName}>
                {emp.fullName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Projects</option>
            {projectOptions.map((prj) => (
              <option key={prj.id} value={prj.id}>
                {prj.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by client"
            value={clientFilter}
            onChange={(e) => {
              setClientFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Clients</option>
            {clientOptions.map((cli) => (
              <option key={cli.id} value={cli.id}>
                {cli.companyName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by submission date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Submission Dates</option>
            <option value="today">Today (Dec 18)</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>

          <select
            aria-label="Sort submissions"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="h-[34px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="submitted-desc">Sort: Newest Submission</option>
            <option value="submitted-asc">Sort: Oldest Submission</option>
            <option value="priority-high">Sort: Priority (High to Low)</option>
            <option value="priority-low">Sort: Priority (Low to High)</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="h-[34px] rounded-[8px] border border-[#E4E1E0] bg-white px-3.5 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      </section>

      {/* 4. Submission Cards / List */}
      <TaskReviewsView
        reviews={paginatedReviews}
        onSelectReview={(rev) => setSelectedReviewTaskId(rev.taskId)}
        viewMode={viewMode}
        actionLabel="Review Submission"
        emptyTitle="No submissions in this review stage"
        emptyDescription="Switch tabs or adjust filters to inspect other team task submissions."
      />

      {/* 5. Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-2.5 text-[12px]">
          <span className="text-[#666662]">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredReviews.length)} of {filteredReviews.length}{' '}
            submissions
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-[30px] rounded-[8px] border border-[#E4E1E0] px-3 text-[11px] font-medium text-[#292929] disabled:opacity-45 hover:border-[#292929] cursor-pointer disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="px-2 font-medium text-[#292929]">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-[30px] rounded-[8px] border border-[#E4E1E0] px-3 text-[11px] font-medium text-[#292929] disabled:opacity-45 hover:border-[#292929] cursor-pointer disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* 6. Review Submission Drawer */}
      <SubmissionDetailsDrawer
        review={selectedReview}
        authToken={apiToken}
        onClose={handleCloseDrawer}
        onApplyReviewDecision={handleApplyReviewDecision}
        currentReviewerName={leadName}
        useDirectReviewActions
      />
    </div>
  );
}
