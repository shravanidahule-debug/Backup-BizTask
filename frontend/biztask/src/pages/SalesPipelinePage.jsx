import { useMemo, useState } from 'react';
import ToastNotification from '../components/ui/ToastNotification';
import KpiCard from '../components/dashboard/KpiCard';
import {
  IconCheckCircle,
  IconFilter,
  IconGrowthAnalytics,
  IconKanban,
  IconList,
  IconPlus,
  IconSalesPipeline,
  IconSearch,
} from '../components/icons/NavIcons';
import LeadDetailsDrawer from '../components/sales/LeadDetailsDrawer';
import LeadFormDrawer from '../components/sales/LeadFormDrawer';
import LeadKanbanBoard from '../components/sales/LeadKanbanBoard';
import LeadListView from '../components/sales/LeadListView';
import LeadStageConfirmModal from '../components/sales/LeadStageConfirmModal';
import { createLead as createLeadRequest, sendLeadOnboardingInvitation, updateLead as updateLeadRequest } from '../services/leadService';
import { addDaysToDateStr, getTodayDateStr } from '../utils/dateTime';
import {
  computePipelineMetrics,
  getEligibleSalesReps,
  isFollowUpOverdue,
  LEAD_SOURCES,
  PIPELINE_STAGES,
} from '../data/salesPipelineData';

const PAGE_SIZE = 6;

function formatTimestampNow() {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

export default function SalesPipelinePage({
  leads,
  employees,
  clients,
  onboardingRequests,
  onLeadsChange,
  onQueueOnboardingRequest,
  onNavigateClientOnboarding,
  apiToken,
  leadsLoadError = '',
}) {
  const [viewMode, setViewMode] = useState('kanban'); // Kanban selected by default

  // Search, Filters & Sort
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [repFilter, setRepFilter] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [sortBy, setSortBy] = useState('followup-asc');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Pagination (List view)
  const [page, setPage] = useState(1);

  // Drawers & Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingLead, setEditingLead] = useState(null);
  const [selectedLeadId, setSelectedLeadId] = useState(null);
  const [stageConfirm, setStageConfirm] = useState(null); // { lead, targetStage }
  const [feedback, setFeedback] = useState(null);

  const persistLead = async (lead, isNew = false) => {
    if (!apiToken) return;
    if (isNew) await createLeadRequest(apiToken, lead);
    else await updateLeadRequest(apiToken, lead);
  };

  const salesEmployees = employees;
  const reps = useMemo(() => getEligibleSalesReps(salesEmployees), [salesEmployees]);
  const metrics = useMemo(() => computePipelineMetrics(leads), [leads]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    sourceFilter !== 'all' ||
    repFilter !== 'all' ||
    stageFilter !== 'all' ||
    dateFilter !== 'all';

  const activeFilterCount = [
    sourceFilter !== 'all',
    repFilter !== 'all',
    stageFilter !== 'all',
    dateFilter !== 'all',
  ].filter(Boolean).length;

  const filteredAndSortedLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const today = getTodayDateStr();
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const weekStart = addDaysToDateStr(today, -((weekday + 6) % 7));
    const weekEnd = addDaysToDateStr(weekStart, 6);

    const filtered = leads.filter((lead) => {
      if (sourceFilter !== 'all' && lead.leadSource !== sourceFilter) return false;
      if (repFilter !== 'all' && lead.assignedRepId !== repFilter) return false;
      if (stageFilter !== 'all' && lead.stage !== stageFilter) return false;

      if (dateFilter !== 'all') {
        const d = lead.followUpDate || '';
        if (dateFilter === 'today' && d !== today) return false;
        if (dateFilter === 'overdue' && !isFollowUpOverdue(lead)) return false;
        if (dateFilter === 'this-week' && (d < weekStart || d > weekEnd)) return false;
        if (dateFilter === 'upcoming' && (!d || d < today)) return false;
      }

      if (q) {
        const hay = [
          lead.id,
          lead.companyName,
          lead.contactPerson,
          lead.email,
          lead.phone,
          lead.assignedRepName,
          ...lead.services,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'followup-asc')
        return (a.followUpDate || '9999-12-31').localeCompare(b.followUpDate || '9999-12-31');
      if (sortBy === 'value-desc')
        return (Number(b.estimatedValue) || 0) - (Number(a.estimatedValue) || 0);
      if (sortBy === 'company-asc')
        return a.companyName.localeCompare(b.companyName);
      if (sortBy === 'created-desc')
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      return 0;
    });
  }, [leads, searchQuery, sourceFilter, repFilter, stageFilter, dateFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedLeads.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedLeads = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAndSortedLeads.slice(start, start + PAGE_SIZE);
  }, [filteredAndSortedLeads, safePage]);

  const selectedLead = useMemo(
    () => leads.find((l) => l.id === selectedLeadId) || null,
    [leads, selectedLeadId],
  );

  const handleClearFilters = () => {
    setSearchQuery('');
    setSourceFilter('all');
    setRepFilter('all');
    setStageFilter('all');
    setDateFilter('all');
    setPage(1);
  };

  const handleSaveLead = async (formData) => {
    const timestamp = formatTimestampNow();
    if (editingLead) {
      const current = leads.find((lead) => lead.id === editingLead.id);
      const updated = current ? {
                ...current,
                ...formData,
                timeline: [
                  ...(current.timeline || []),
                  {
                    id: `lt-${Date.now()}`,
                    text: `Lead details updated (${formData.assignedRepName}).`,
                    timestamp,
                  },
                ],
              } : null;
      if (!updated) return;
      try {
        await persistLead(updated);
        onLeadsChange((prev) => prev.map((lead) => lead.id === updated.id ? updated : lead));
      } catch (error) { setFeedback({ type: 'error', message: error.message }); return; }
      setFeedback({
        type: 'success',
        message: `${formData.companyName} updated successfully.`,
      });
    } else {
      const nextNum =
        leads.reduce((max, l) => {
          const parsed = Number(String(l.id).replace('LD-', ''));
          return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
        }, 508) + 1;
      const newId = `LD-${nextNum}`;

      const newLead = {
        id: newId,
        ...formData,
        industry: 'Retail & E-Commerce',
        website: '',
        followUpNote: '',
        lostReason: '',
        queuedForOnboarding: false,
        createdAt: new Date().toISOString(),
        communicationHistory: [],
        timeline: [
          {
            id: `lt-${Date.now()}`,
            text: `Lead created in ${formData.stage} stage and assigned to ${formData.assignedRepName}.`,
            timestamp,
          },
        ],
      };

      try {
        await persistLead(newLead, true);
        onLeadsChange((prev) => [newLead, ...prev]);
      } catch (error) { setFeedback({ type: 'error', message: error.message }); return; }
      setFeedback({
        type: 'success',
        message: `Lead ${newId} (${formData.companyName}) added to ${formData.stage}.`,
      });
    }

    setIsFormOpen(false);
    setEditingLead(null);
  };

  const handleRequestStageChange = async (lead, targetStage) => {
    if (!lead || lead.stage === targetStage) return;

    if (targetStage === 'Converted' || targetStage === 'Lost') {
      setStageConfirm({ lead, targetStage });
      return;
    }

    const timestamp = formatTimestampNow();
    const updated = {
      ...lead,
      stage: targetStage,
      timeline: [
                ...(lead.timeline || []),
                {
                  id: `lt-${Date.now()}`,
                  text: `Stage moved from ${lead.stage} to ${targetStage}.`,
                  timestamp,
                },
              ],
    };
    try {
      await persistLead(updated);
      onLeadsChange((prev) => prev.map((item) => item.id === lead.id ? updated : item));
    } catch (error) { setFeedback({ type: 'error', message: error.message }); return; }
    setFeedback({
      type: 'success',
      message: `${lead.companyName} moved to ${targetStage}.`,
    });
  };

  const handleConfirmConvert = async (leadId, queueOnboarding) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    const timestamp = formatTimestampNow();

    let onboardingNote = 'Marked Converted (ready for Client Onboarding).';
    let onboardingRequestId = lead.onboardingRequestId || '';
    if (queueOnboarding) {
      const alreadyClient = clients.some(
        (c) =>
          c.companyName.toLowerCase() === lead.companyName.toLowerCase() ||
          c.email.toLowerCase() === lead.email.toLowerCase(),
      );
      const alreadyQueued = onboardingRequests.some(
        (r) =>
          r.companyName.toLowerCase() === lead.companyName.toLowerCase() ||
          r.email.toLowerCase() === lead.email.toLowerCase(),
      );

      if (!alreadyClient && !alreadyQueued) {
        try {
          const request = await onQueueOnboardingRequest(lead);
          onboardingRequestId = request?.id || '';
        }
        catch (error) { setFeedback({ type: 'error', message: error.message }); return; }
        onboardingNote =
          'Converted and invited to complete the Google Form. The onboarding request will appear after a successful submission.';
      } else {
        onboardingNote =
          'Converted (matching company/email already exists in Client Management records).';
      }
    }

    const updated = {
              ...lead,
              stage: 'Converted',
              queuedForOnboarding: queueOnboarding || lead.queuedForOnboarding,
              onboardingRequestId,
              timeline: [
                ...(lead.timeline || []),
                {
                  id: `lt-${Date.now()}`,
                  text: `Marked Converted. ${onboardingNote}`,
                  timestamp,
                },
              ],
            };
    try {
      await persistLead(updated);
      onLeadsChange((prev) => prev.map((item) => item.id === leadId ? updated : item));
    } catch (error) { setFeedback({ type: 'error', message: error.message }); return; }

    setStageConfirm(null);
    setFeedback({
      type: 'success',
      message: `${lead.companyName} ${onboardingNote}`,
    });
  };

  const handleConfirmLost = async (leadId, reason) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    const timestamp = formatTimestampNow();

    const updated = {
              ...lead,
              stage: 'Lost',
              lostReason: reason || lead.lostReason,
              timeline: [
                ...(lead.timeline || []),
                {
                  id: `lt-${Date.now()}`,
                  text: `Marked Lost${reason ? ` (${reason})` : ''}. History retained.`,
                  timestamp,
                },
              ],
            };
    try {
      await persistLead(updated);
      onLeadsChange((prev) => prev.map((item) => item.id === leadId ? updated : item));
    } catch (error) { setFeedback({ type: 'error', message: error.message }); return; }

    setStageConfirm(null);
    setFeedback({
      type: 'success',
      message: `${lead.companyName} marked Lost with full history retained.`,
    });
  };

  const handleScheduleFollowUp = async (leadId, nextDate, nextNote) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    const timestamp = formatTimestampNow();

    const updated = {
              ...lead,
              followUpDate: nextDate,
              followUpNote: nextNote,
              timeline: [
                ...(lead.timeline || []),
                {
                  id: `lt-${Date.now()}`,
                  text: `Follow-up scheduled for ${nextDate}${nextNote ? `: ${nextNote}` : ''}.`,
                  timestamp,
                },
              ],
            };
    try {
      await persistLead(updated);
      onLeadsChange((prev) => prev.map((item) => item.id === leadId ? updated : item));
    } catch (error) { setFeedback({ type: 'error', message: error.message }); return; }
    setFeedback({
      type: 'success',
      message: `Follow-up scheduled for ${lead.companyName} on ${nextDate}.`,
    });
  };

  const handleAddInternalNote = async (leadId, noteText) => {
    const timestamp = formatTimestampNow();
    const lead = leads.find((item) => item.id === leadId);
    if (!lead) return;
    const updated = {
              ...lead,
              communicationHistory: [
                {
                  id: `cm-${Date.now()}`,
                  channel: 'Internal Note',
                  summary: noteText,
                  timestamp,
                },
                ...(lead.communicationHistory || []),
              ],
              timeline: [
                ...(lead.timeline || []),
                {
                  id: `lt-${Date.now()}`,
                  text: `Internal note logged: "${noteText}"`,
                  timestamp,
                },
              ],
            };
    try {
      await persistLead(updated);
      onLeadsChange((prev) => prev.map((item) => item.id === leadId ? updated : item));
    } catch (error) { setFeedback({ type: 'error', message: error.message }); return; }
    setFeedback({ type: 'success', message: 'Internal note logged.' });
  };

  return (
    <div className="flex min-w-0 w-full flex-col gap-[16px]">
      {/* 1. Heading & Add Lead */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Sales Pipeline
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            Track incoming leads across stages, schedule follow-ups, and hand off conversions for onboarding.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingLead(null);
            setIsFormOpen(true);
          }}
          className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors duration-150 cursor-pointer"
        >
          <IconPlus className="w-[15px] h-[15px] text-[#F5D66F]" />
          <span>Add Lead</span>
        </button>
      </section>

      {/* Feedback Banner */}
      {leadsLoadError && <div role="alert" className="rounded-[14px] border border-[#E6B8B8] bg-[#FBE4E4] px-4 py-3 text-[12px] text-[#8E2A2A]">Lead API error: {leadsLoadError}</div>}
      <ToastNotification feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* 2. KPI Summary Cards */}
      <section
        aria-label="Sales pipeline summary metrics"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Total Leads"
          value={metrics.totalLeads}
          subtitle="All tracked pipeline records"
          tone="blue"
          icon={<IconSalesPipeline className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Open Leads"
          value={metrics.openLeads}
          subtitle="New, Contacted & Interested"
          tone="lavender"
          icon={<IconSalesPipeline className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Converted Leads"
          value={metrics.convertedLeads}
          subtitle="Ready for onboarding approval"
          tone="yellow"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Conversion Rate"
          value={`${metrics.conversionRate}%`}
          subtitle={`Converted / Total (${metrics.convertedLeads}/${metrics.totalLeads})`}
          tone="beige"
          icon={<IconGrowthAnalytics className="w-[18px] h-[18px]" />}
        />
      </section>

      {/* 3. Search, Filters, Sort & Kanban/List Toggle */}
      <section
        aria-label="Sales pipeline filters"
        className="rounded-[20px] border border-[#E4E1E0] bg-white p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6E6B]">
              <IconSearch className="w-[15px] h-[15px]" />
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search by company, contact, service, or rep..."
              aria-label="Search leads"
              className="h-[38px] w-full rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] pl-9 pr-4 text-[13px] text-[#292929] placeholder:text-[#7A7A76] focus:border-[#292929] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMobileFilters((p) => !p)}
              aria-expanded={showMobileFilters}
              className="inline-flex md:hidden h-[38px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
            >
              <IconFilter />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </button>

            <select
              aria-label="Sort leads"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              className="h-[38px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
            >
              <option value="followup-asc">Sort: Follow-up (Earliest)</option>
              <option value="value-desc">Sort: Deal Value (High &rarr; Low)</option>
              <option value="company-asc">Sort: Company (A &rarr; Z)</option>
              <option value="created-desc">Sort: Newest</option>
            </select>

            <div
              role="group"
              aria-label="Pipeline view mode"
              className="inline-flex h-[38px] items-center rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] p-1"
            >
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                aria-pressed={viewMode === 'kanban'}
                className={[
                  'inline-flex h-[28px] items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium transition-colors duration-150 cursor-pointer',
                  viewMode === 'kanban'
                    ? 'bg-[#292929] text-white'
                    : 'text-[#52524E] hover:text-[#292929]',
                ].join(' ')}
              >
                <IconKanban />
                <span>Kanban</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-pressed={viewMode === 'list'}
                className={[
                  'inline-flex h-[28px] items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium transition-colors duration-150 cursor-pointer',
                  viewMode === 'list'
                    ? 'bg-[#292929] text-white'
                    : 'text-[#52524E] hover:text-[#292929]',
                ].join(' ')}
              >
                <IconList />
                <span>List</span>
              </button>
            </div>
          </div>
        </div>

        <div
          className={[
            showMobileFilters ? 'grid' : 'hidden md:grid',
            'grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5 pt-1',
          ].join(' ')}
        >
          <select
            aria-label="Filter by lead source"
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Sources</option>
            {LEAD_SOURCES.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by representative"
            value={repFilter}
            onChange={(e) => {
              setRepFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Representatives</option>
            {reps.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.fullName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by stage"
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Stages</option>
            {PIPELINE_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by follow-up date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Follow-up Dates</option>
            <option value="today">Today (Dec 18)</option>
            <option value="overdue">Overdue Follow-ups</option>
            <option value="this-week">This Week</option>
            <option value="upcoming">Upcoming</option>
          </select>

          <button
            type="button"
            disabled={!hasActiveFilters}
            onClick={handleClearFilters}
            className="h-[36px] rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] hover:border-[#292929] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            Clear Filters
          </button>
        </div>
      </section>

      {/* 4. Kanban (default) or List View */}
      {viewMode === 'kanban' ? (
        <LeadKanbanBoard
          leads={filteredAndSortedLeads}
          employees={salesEmployees}
          onSelectLead={(lead) => setSelectedLeadId(lead.id)}
          onEditLead={(lead) => {
            setEditingLead(lead);
            setIsFormOpen(true);
          }}
          onRequestStageChange={handleRequestStageChange}
        />
      ) : (
        <LeadListView
          leads={paginatedLeads}
          totalFilteredCount={filteredAndSortedLeads.length}
          page={safePage}
          totalPages={totalPages}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onSelectLead={(lead) => setSelectedLeadId(lead.id)}
          onEditLead={(lead) => {
            setEditingLead(lead);
            setIsFormOpen(true);
          }}
          onRequestStageChange={handleRequestStageChange}
          onClearFilters={handleClearFilters}
        />
      )}

      {/* Add / Edit Lead Drawer */}
      <LeadFormDrawer
        isOpen={isFormOpen}
        editingLead={editingLead}
        leads={leads}
        employees={salesEmployees}
        onClose={() => {
          setIsFormOpen(false);
          setEditingLead(null);
        }}
        onSave={handleSaveLead}
      />

      {/* Lead Details Drawer */}
      <LeadDetailsDrawer
        lead={selectedLead}
        employees={salesEmployees}
        onClose={() => setSelectedLeadId(null)}
        onEdit={(lead) => {
          setSelectedLeadId(null);
          setEditingLead(lead);
          setIsFormOpen(true);
        }}
        onRequestStageChange={handleRequestStageChange}
        onScheduleFollowUp={handleScheduleFollowUp}
        onAddNote={handleAddInternalNote}
        onNavigateOnboarding={async () => {
          if (!apiToken) {
            setFeedback({ type: 'error', message: 'Sign in to the backend before sending an onboarding invitation.' });
            return;
          }
          try {
            await sendLeadOnboardingInvitation(apiToken, selectedLead.id);
            await onNavigateClientOnboarding();
          } catch (error) {
            setFeedback({ type: 'error', message: error.message || 'Failed to send onboarding invitation.' });
          }
        }}
      />

      {/* Convert / Lost Confirmation Modal */}
      <LeadStageConfirmModal
        modalState={stageConfirm}
        onCancel={() => setStageConfirm(null)}
        onConfirmConvert={handleConfirmConvert}
        onConfirmLost={handleConfirmLost}
      />
    </div>
  );
}
