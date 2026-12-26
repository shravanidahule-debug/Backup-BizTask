import { useMemo, useState } from 'react';
import ToastNotification from '../components/ui/ToastNotification';
import { deleteClientRecord, resendClientInvite, saveClientRecord } from '../services/clientService';
import ClientDirectoryTable from '../components/clients/ClientDirectoryTable';
import ClientEditDrawer from '../components/clients/ClientEditDrawer';
import ClientProfileDrawer from '../components/clients/ClientProfileDrawer';
import ClientWorkRequestsAdminView from '../components/clients/ClientWorkRequestsAdminView';
import { isPendingWorkRequest } from '../utils/workRequestUtils';
import OnboardingActionModal from '../components/clients/OnboardingActionModal';
import OnboardingRequestsView from '../components/clients/OnboardingRequestsView';
import OnboardingReviewDrawer from '../components/clients/OnboardingReviewDrawer';
import KpiCard from '../components/dashboard/KpiCard';
import {
  IconAttendance,
  IconCheckCircle,
  IconClients,
  IconFilter,
  IconSearch,
  IconUser,
} from '../components/icons/NavIcons';
import {
  buildCompanyInitials,
  CLIENT_ACCOUNT_STATUSES,
  CLIENT_INDUSTRIES,
  CLIENT_SERVICES,
  getClientProjects,
  ONBOARDING_APPROVAL_STATUSES,
} from '../data/clientManagementData';

const PAGE_SIZE = 5;

export default function ClientManagementPage({
  role,
  clients,
  onboardingRequests,
  workRequests = [],
  teams,
  employees,
  tasks,
  invoices = null,
  initialTab = 'all',
  onClientsChange,
  onOnboardingChange,
  onWorkRequestsChange,
  onOpenTaskDetails,
  apiToken,
  clientRecordsLoadError = '',
}) {
  const [activeTab, setActiveTab] = useState(() => initialTab); // 'all' | 'onboarding'

  // Search, Filters & Sort
  const [searchQuery, setSearchQuery] = useState('');
  const [industryFilter, setIndustryFilter] = useState('all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name-asc');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Pagination (for All Clients directory)
  const [page, setPage] = useState(1);

  // Drawers & Modals
  const [selectedClientId, setSelectedClientId] = useState(null);
  const [editingClient, setEditingClient] = useState(null);
  const [reviewingRequestId, setReviewingRequestId] = useState(null);
  const [actionModal, setActionModal] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const canManage = role === 'super_admin' || role === 'admin';
  const actorRoleLabel = role === 'admin' ? 'Admin' : 'Super Admin';

  // KPI metrics: unapproved onboarding submissions are NEVER counted as active clients
  const kpis = useMemo(() => {
    return {
      totalClients: clients.length,
      activeClients: clients.filter((c) => c.status === 'Active').length,
      pendingApprovals: onboardingRequests.filter(
        (r) => r.approvalStatus === 'Pending',
      ).length,
      inactiveClients: clients.filter((c) => c.status === 'Inactive').length,
    };
  }, [clients, onboardingRequests]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    industryFilter !== 'all' ||
    serviceFilter !== 'all' ||
    statusFilter !== 'all';

  const activeFilterCount = [
    industryFilter !== 'all',
    serviceFilter !== 'all',
    statusFilter !== 'all',
  ].filter(Boolean).length;

  const filteredAndSortedClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = clients.filter((client) => {
      if (industryFilter !== 'all' && client.industry !== industryFilter) return false;
      if (serviceFilter !== 'all' && !client.services.includes(serviceFilter)) return false;
      if (statusFilter !== 'all' && client.status !== statusFilter) return false;

      if (q) {
        const hay = [
          client.companyName,
          client.clientCode,
          client.primaryContact,
          client.email,
          client.industry,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name-asc') return a.companyName.localeCompare(b.companyName);
      if (sortBy === 'onboarded-desc')
        return (b.onboardingDate || '').localeCompare(a.onboardingDate || '');
      if (sortBy === 'projects-desc')
        return getClientProjects(b, tasks).length - getClientProjects(a, tasks).length;
      if (sortBy === 'code-asc') return a.clientCode.localeCompare(b.clientCode);
      return 0;
    });
  }, [clients, tasks, searchQuery, industryFilter, serviceFilter, statusFilter, sortBy]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return onboardingRequests.filter((req) => {
      if (industryFilter !== 'all' && req.industry !== industryFilter) return false;
      if (serviceFilter !== 'all' && !req.requestedServices.includes(serviceFilter)) {
        return false;
      }
      if (statusFilter !== 'all' && req.approvalStatus !== statusFilter) return false;

      if (q) {
        const hay = [
          req.companyName,
          req.contactPerson,
          req.email,
          req.industry,
          req.id,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [onboardingRequests, searchQuery, industryFilter, serviceFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedClients.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedClients = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAndSortedClients.slice(start, start + PAGE_SIZE);
  }, [filteredAndSortedClients, safePage]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId],
  );

  const reviewingRequest = useMemo(
    () => onboardingRequests.find((r) => r.id === reviewingRequestId) || null,
    [onboardingRequests, reviewingRequestId],
  );

  const handleTabSwitch = (nextTab) => {
    setActiveTab(nextTab);
    setStatusFilter('all');
    setPage(1);
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setIndustryFilter('all');
    setServiceFilter('all');
    setStatusFilter('all');
    setPage(1);
  };

  const handleSaveClientEdit = async (clientId, formData) => {
    const existing = clients.find((client) => client.id === clientId);
    if (!existing) return;
    const updated = {
              ...existing,
              ...formData,
              initials: buildCompanyInitials(formData.companyName),
              activities: [
                {
                  id: `ca-${Date.now()}`,
                  type: 'Account Update',
                  text: `Client profile details updated by ${actorRoleLabel}.`,
                  timestamp: 'Just now',
                },
                ...(existing.activities || []),
              ],
            };
    try {
      if (apiToken) await saveClientRecord(apiToken, 'client', updated);
      onClientsChange((prev) => prev.map((client) => client.id === clientId ? updated : client));
    } catch (error) {
      setFeedback({ type: 'error', message: error.message });
      return;
    }
    setEditingClient(null);
    setFeedback({
      type: 'success',
      message: `${formData.companyName} updated successfully.`,
    });
  };

  const handleDeleteClient = async (client) => {
    if (!window.confirm(`Delete ${client.companyName}? This removes it from the client directory.`)) return;
    try {
      if (apiToken) await deleteClientRecord(apiToken, client.id);
      onClientsChange((prev) => prev.filter((item) => item.id !== client.id));
      setSelectedClientId(null);
      setFeedback({ type: 'success', message: `${client.companyName} deleted.` });
    } catch (error) {
      setFeedback({ type: 'error', message: error.message });
    }
  };

  const handleResendClientInvite = async (client) => {
    try {
      if (!apiToken) throw new Error('A backend session is required to resend the invitation.');
      const result = await resendClientInvite(apiToken, client.id);
      setFeedback({ type: 'success', message: result.message || `Invitation sent to ${client.email}.` });
    } catch (error) {
      setFeedback({ type: 'error', message: error.message });
    }
  };

  const handleConfirmToggleClientStatus = async (clientId, nextStatus) => {
    const target = clients.find((c) => c.id === clientId);
    if (!target) return;

    const updated = {
      ...target,
      status: nextStatus,
      activities: [
        { id: `ca-${Date.now()}`, type: 'Account Update', text: `Account status changed to ${nextStatus} by ${actorRoleLabel}.`, timestamp: 'Just now' },
        ...(target.activities || []),
      ],
    };
    try {
      if (apiToken) await saveClientRecord(apiToken, 'client', updated);
    } catch (error) {
      setFeedback({ type: 'error', message: error.message });
      return;
    }
    onClientsChange((prev) =>
      prev.map((c) =>
        c.id === clientId
          ? updated
          : c,
      ),
    );
    setActionModal(null);
    setFeedback({
      type: 'success',
      message: `${target.companyName} (${target.clientCode}) is now ${nextStatus}.`,
    });
  };

  const handleConfirmApproveRequest = async (requestId) => {
    const req = onboardingRequests.find((r) => r.id === requestId);
    if (!req) return;

    // Prevent duplicate client records
    const duplicate = clients.some(
      (c) =>
        c.companyName.toLowerCase() === req.companyName.toLowerCase() ||
        c.email.toLowerCase() === req.email.toLowerCase(),
    );

    if (duplicate) {
      setActionModal(null);
      setFeedback({
        type: 'error',
        message: `Cannot approve ${req.companyName}: a client with the same company name or email already exists.`,
      });
      return;
    }

    const nextNum =
      clients.reduce((max, c) => {
        const parsed = Number(String(c.clientCode).replace('CL-', ''));
        return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
      }, 1006) + 1;

    const matchingTeam = teams.find((t) => t.status === 'Active');

    const newClient = {
      id: `cli-${Date.now()}`,
      clientCode: `CL-${nextNum}`,
      onboardingRequestId: req.id,
      companyName: req.companyName,
      initials: buildCompanyInitials(req.companyName),
      primaryContact: req.contactPerson,
      email: req.email,
      phone: req.phone,
      industry: req.industry,
      website: req.website || '',
      services: req.requestedServices,
      assignedTeamId: matchingTeam?.id || '',
      onboardingDate: new Date().toISOString().slice(0, 10),
      status: 'Active',
      notes: req.notes || 'Approved from Google Forms onboarding queue.',
      activities: [
        {
          id: `ca-${Date.now()}`,
          type: 'Onboarding Approved',
          text: `Approved from ${req.source}. Portal access is being provisioned.`,
          timestamp: new Date().toISOString(),
        },
      ],
    };

    let createdRecord;
    try {
      if (apiToken) {
        createdRecord = await saveClientRecord(apiToken, 'client', newClient);
        await saveClientRecord(apiToken, 'onboarding', { ...req, approvalStatus: 'Approved' });
      } else {
        throw new Error('Please sign in to create a Client account.');
      }
    } catch (error) {
      setFeedback({ type: 'error', message: error.message });
      return;
    }
    onClientsChange((prev) => [newClient, ...prev]);
    onOnboardingChange((prev) =>
      prev.map((r) =>
        r.id === requestId ? { ...r, approvalStatus: 'Approved' } : r,
      ),
    );
    setActionModal(null);
    setReviewingRequestId(null);
    setFeedback({
      type: createdRecord?.emailDelivery?.sent === false ? 'error' : 'success',
      message: createdRecord?.message || `${req.companyName} (${newClient.clientCode}) approved and added to Client Directory.`,
    });
  };

  const handleConfirmRejectRequest = async (requestId, reason) => {
    const req = onboardingRequests.find((r) => r.id === requestId);
    if (!req) return;

    const rejected = { ...req, approvalStatus: 'Rejected', rejectionReason: reason };
    try {
      if (apiToken) await saveClientRecord(apiToken, 'onboarding', rejected);
    } catch (error) {
      setFeedback({ type: 'error', message: error.message });
      return;
    }
    onOnboardingChange((prev) =>
      prev.map((r) =>
        r.id === requestId
          ? { ...r, approvalStatus: 'Rejected', rejectionReason: reason }
          : r,
      ),
    );
    setActionModal(null);
    setReviewingRequestId(null);
    setFeedback({
      type: 'success',
      message: `Onboarding request for ${req.companyName} marked Rejected with internal reason.`,
    });
  };

  return (
    <div className="flex flex-col gap-[16px]">
      {/* 1. Heading & Onboarding Requests Button */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Client Management
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            Manage approved client accounts, project progress, and Google Forms onboarding requests.
          </p>
        </div>

        <button
          type="button"
          onClick={() => handleTabSwitch('onboarding')}
          className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors duration-150 cursor-pointer"
        >
          <span>Onboarding Requests</span>
          <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#F5D66F] px-1.5 text-[11px] font-bold text-[#292929]">
            {kpis.pendingApprovals}
          </span>
        </button>
      </section>

      {/* Feedback Banner */}
      {clientRecordsLoadError && (
        <div role="alert" className="rounded-[14px] border border-[#E6B8B8] bg-[#FBE4E4] px-4 py-3 text-[12px] text-[#8E2A2A]">
          Client API error: {clientRecordsLoadError}
        </div>
      )}
      <ToastNotification feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* 2. KPI Summary Cards */}
      <section
        aria-label="Client summary metrics"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Total Clients"
          value={kpis.totalClients}
          subtitle="Approved directory accounts"
          tone="blue"
          icon={<IconClients className="w-[18px] h-[18px]" />}
          onClick={() => handleTabSwitch('all')}
        />
        <KpiCard
          title="Active Clients"
          value={kpis.activeClients}
          subtitle="Currently active engagements"
          tone="lavender"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => {
            handleTabSwitch('all');
            setStatusFilter('Active');
          }}
        />
        <KpiCard
          title="Pending Approvals"
          value={kpis.pendingApprovals}
          subtitle="Awaiting onboarding review"
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
          onClick={() => handleTabSwitch('onboarding')}
        />
        <KpiCard
          title="Inactive Clients"
          value={kpis.inactiveClients}
          subtitle="Paused or deactivated accounts"
          tone="beige"
          icon={<IconUser className="w-[18px] h-[18px]" />}
          onClick={() => {
            handleTabSwitch('all');
            setStatusFilter('Inactive');
          }}
        />
      </section>

      {/* 3. Tabs (All Clients & Onboarding Requests) */}
      <div
        role="tablist"
        aria-label="Client management views"
        className="flex flex-wrap items-center gap-2 border-b border-[#E4E1E0] pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'all'}
          onClick={() => handleTabSwitch('all')}
          className={[
            'inline-flex h-[36px] items-center gap-2 rounded-[8px] px-4 text-[12px] font-medium transition-colors duration-150 cursor-pointer',
            activeTab === 'all'
              ? 'bg-[#292929] text-[#F5D66F]'
              : 'border border-[#E4E1E0] bg-white text-[#52524E] hover:text-[#292929]',
          ].join(' ')}
        >
          <span>All Clients</span>
          <span
            className={[
              'rounded-full px-2 py-0.5 text-[10px] font-semibold',
              activeTab === 'all' ? 'bg-white/15 text-white' : 'bg-[#F8F8F6] text-[#292929]',
            ].join(' ')}
          >
            {clients.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'onboarding'}
          onClick={() => handleTabSwitch('onboarding')}
          className={[
            'inline-flex h-[36px] items-center gap-2 rounded-[8px] px-4 text-[12px] font-medium transition-colors duration-150 cursor-pointer',
            activeTab === 'onboarding'
              ? 'bg-[#292929] text-[#F5D66F]'
              : 'border border-[#E4E1E0] bg-white text-[#52524E] hover:text-[#292929]',
          ].join(' ')}
        >
          <span>Onboarding Requests</span>
          <span className="rounded-full bg-[#F5D66F] px-2 py-0.5 text-[10px] font-bold text-[#292929]">
            {kpis.pendingApprovals}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'work-requests'}
          onClick={() => handleTabSwitch('work-requests')}
          className={[
            'inline-flex h-[36px] items-center gap-2 rounded-[8px] px-4 text-[12px] font-medium transition-colors duration-150 cursor-pointer',
            activeTab === 'work-requests'
              ? 'bg-[#292929] text-[#F5D66F]'
              : 'border border-[#E4E1E0] bg-white text-[#52524E] hover:text-[#292929]',
          ].join(' ')}
        >
          <span>Work Requests</span>
          <span className="rounded-full bg-[#F5D66F] px-2 py-0.5 text-[10px] font-bold text-[#292929]">
            {workRequests.filter((r) => isPendingWorkRequest(r)).length}
          </span>
        </button>
      </div>

      {/* 4. Search, Filters & Sort */}
      <section
        aria-label="Client filters"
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
              placeholder={
                activeTab === 'all'
                  ? 'Search by company, client ID, contact, or industry...'
                  : 'Search onboarding submissions by company, contact, or email...'
              }
              aria-label="Search clients"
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

            {activeTab === 'all' && (
              <select
                aria-label="Sort clients"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setPage(1);
                }}
                className="h-[38px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
              >
                <option value="name-asc">Sort: Company (A &rarr; Z)</option>
                <option value="onboarded-desc">Sort: Onboarding Date (Newest)</option>
                <option value="projects-desc">Sort: Projects (Most)</option>
                <option value="code-asc">Sort: Client ID</option>
              </select>
            )}
          </div>
        </div>

        <div
          className={[
            showMobileFilters ? 'grid' : 'hidden md:grid',
            'grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 pt-1',
          ].join(' ')}
        >
          <select
            aria-label="Filter by industry"
            value={industryFilter}
            onChange={(e) => {
              setIndustryFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Industries</option>
            {CLIENT_INDUSTRIES.map((ind) => (
              <option key={ind} value={ind}>
                {ind}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by service"
            value={serviceFilter}
            onChange={(e) => {
              setServiceFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Services</option>
            {CLIENT_SERVICES.map((srv) => (
              <option key={srv} value={srv}>
                {srv}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Statuses</option>
            {(activeTab === 'all'
              ? CLIENT_ACCOUNT_STATUSES
              : ONBOARDING_APPROVAL_STATUSES
            ).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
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

      {/* 5. Active Tab Content */}
      {activeTab === 'all' ? (
        <ClientDirectoryTable
          clients={paginatedClients}
          tasks={tasks}
          totalFilteredCount={filteredAndSortedClients.length}
          page={safePage}
          totalPages={totalPages}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          canManage={canManage}
          onViewProfile={(client) => setSelectedClientId(client.id)}
          onEditClient={(client) => setEditingClient(client)}
          onRequestToggleStatus={(client) =>
            setActionModal({ type: 'toggle-client-status', client })
          }
          onDeleteClient={handleDeleteClient}
          onResendInvite={handleResendClientInvite}
          onClearFilters={handleClearFilters}
        />
      ) : activeTab === 'work-requests' ? (
        <ClientWorkRequestsAdminView
          workRequests={workRequests}
          searchQuery={searchQuery}
          apiToken={apiToken}
          onWorkRequestsChange={onWorkRequestsChange}
          onFeedback={setFeedback}
        />
      ) : (
        <OnboardingRequestsView
          requests={filteredRequests}
          onReview={(req) => setReviewingRequestId(req.id)}
          onApprove={(req) => setActionModal({ type: 'approve', request: req })}
          onReject={(req) => setActionModal({ type: 'reject', request: req })}
          onClearFilters={handleClearFilters}
        />
      )}

      {/* Client Profile Drawer */}
      <ClientProfileDrawer
        client={selectedClient}
        teams={teams}
        employees={employees}
        tasks={tasks}
        invoices={invoices}
        canManage={canManage}
        onClose={() => setSelectedClientId(null)}
        onEdit={(client) => {
          setSelectedClientId(null);
          setEditingClient(client);
        }}
        onOpenTaskDetails={(task) => {
          setSelectedClientId(null);
          onOpenTaskDetails(task.id);
        }}
      />

      {/* Edit Client Drawer */}
      <ClientEditDrawer
        client={editingClient}
        clients={clients}
        teams={teams}
        onClose={() => setEditingClient(null)}
        onSave={handleSaveClientEdit}
      />

      {/* Onboarding Review Drawer */}
      <OnboardingReviewDrawer
        request={reviewingRequest}
        onClose={() => setReviewingRequestId(null)}
        onApprove={(req) => setActionModal({ type: 'approve', request: req })}
        onReject={(req) => setActionModal({ type: 'reject', request: req })}
      />

      {/* Approve / Reject / Status Confirmation Modal */}
      <OnboardingActionModal
        modalState={actionModal}
        onCancel={() => setActionModal(null)}
        onConfirmApprove={handleConfirmApproveRequest}
        onConfirmReject={handleConfirmRejectRequest}
        onConfirmToggleClientStatus={handleConfirmToggleClientStatus}
      />
    </div>
  );
}
