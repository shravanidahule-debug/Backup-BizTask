import { useEffect, useMemo, useState } from 'react';
import KpiCard from '../components/dashboard/KpiCard';
import {
  IconAttendance,
  IconCheckCircle,
  IconClose,
  IconFilter,
  IconInvoices,
  IconPlus,
  IconSearch,
  IconUpload,
} from '../components/icons/NavIcons';
import FinanceExportModal from '../components/invoices/FinanceExportModal';
import InvoiceConfirmModal from '../components/invoices/InvoiceConfirmModal';
import InvoiceDetailsDrawer from '../components/invoices/InvoiceDetailsDrawer';
import InvoiceDirectoryTable from '../components/invoices/InvoiceDirectoryTable';
import InvoiceFormDrawer from '../components/invoices/InvoiceFormDrawer';
import InvoicePreviewModal from '../components/invoices/InvoicePreviewModal';
import RecordPaymentModal from '../components/invoices/RecordPaymentModal';
import { createInvoice, deleteInvoice, downloadInvoiceReport, queueInvoiceReminder, recordInvoicePayment, updateInvoice, updateInvoiceStatus } from '../services/invoiceService';
import { fetchProjects } from '../services/projectService';
import { addDaysToDateStr, getTodayDateStr } from '../utils/dateTime';
import {
  computeFinanceKpis,
  formatCurrencyAmount,
  INVOICE_STATUSES,
  isInvoiceOverdue,
} from '../data/invoicesFinanceData';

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

/**
 * Super Admin Invoices & Finance Module (Task 1.12).
 * Excludes Draft and Cancelled invoices from total receivables; treats Overdue strictly
 * as a subset of Outstanding Amount; enforces confirmation for issuing/cancelling.
 */
export default function InvoicesFinancePage({
  invoices,
  clients,
  currentUser,
  onInvoicesChange,
  apiToken = '',
  openInvoiceIdSignal = null,
}) {
  // Search, Filters, Sort & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [dateRangeFilter, setDateRangeFilter] = useState('all'); // 'all' | 'this-month' | 'last-30' | 'overdue'
  const [sortBy, setSortBy] = useState('newest');
  const [page, setPage] = useState(1);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Drawers & Modals
  const [formState, setFormState] = useState({ isOpen: false, editingInvoice: null });
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectsError, setProjectsError] = useState('');

  useEffect(() => {
    if (!apiToken) {
      setProjects([]);
      return undefined;
    }
    let cancelled = false;
    setProjectsError('');
    fetchProjects(apiToken)
      .then((rows) => {
        if (!cancelled) setProjects(rows);
      })
      .catch((err) => {
        if (!cancelled) {
          setProjects([]);
          setProjectsError(err.message || 'Failed to load projects.');
        }
      });
    return () => { cancelled = true; };
  }, [apiToken]);
  useEffect(() => {
    if (openInvoiceIdSignal) setSelectedInvoiceId(openInvoiceIdSignal);
  }, [openInvoiceIdSignal]);
  const [previewInvoice, setPreviewInvoice] = useState(null);
  const [paymentTarget, setPaymentTarget] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // { type: 'issue' | 'cancel', target, isNewForm?: boolean }
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [notice, setNotice] = useState(null);

  const kpis = useMemo(
    () => computeFinanceKpis(invoices, getTodayDateStr()),
    [invoices],
  );

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (clientFilter !== 'all' && inv.clientId !== clientFilter) return false;

      const today = getTodayDateStr();
      if (dateRangeFilter === 'this-month' && !inv.issueDate.startsWith(today.slice(0, 7))) return false;
      if (dateRangeFilter === 'last-30' && inv.issueDate < addDaysToDateStr(today, -29)) return false;
      if (dateRangeFilter === 'overdue' && inv.status !== 'Overdue' && !isInvoiceOverdue(inv)) {
        return false;
      }

      if (q) {
        const hay = `${inv.invoiceNumber} ${inv.clientName} ${inv.projectName} ${inv.notes} ${inv.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'newest') return (b.issueDate || '').localeCompare(a.issueDate || '');
      if (sortBy === 'due-asc') return (a.dueDate || '').localeCompare(b.dueDate || '');
      if (sortBy === 'total-desc') return (b.totalAmount || 0) - (a.totalAmount || 0);
      if (sortBy === 'balance-desc') {
        const balA = (a.totalAmount || 0) - (a.amountPaid || 0);
        const balB = (b.totalAmount || 0) - (b.amountPaid || 0);
        return balB - balA;
      }
      return 0;
    });
  }, [invoices, statusFilter, clientFilter, dateRangeFilter, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedInvoices = filteredAndSorted.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const selectedInvoice = useMemo(
    () => invoices.find((i) => i.id === selectedInvoiceId) || null,
    [invoices, selectedInvoiceId],
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'all' ||
    clientFilter !== 'all' ||
    dateRangeFilter !== 'all';

  const activeFilterCount = [
    statusFilter !== 'all',
    clientFilter !== 'all',
    dateRangeFilter !== 'all',
  ].filter(Boolean).length;

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setClientFilter('all');
    setDateRangeFilter('all');
    setPage(1);
  };

  const getNextDraftNumber = () => {
    const maxDraft = invoices.reduce((max, inv) => {
      if (String(inv.invoiceNumber).startsWith('DRAFT-')) {
        const n = Number(String(inv.invoiceNumber).replace('DRAFT-', ''));
        return Number.isFinite(n) ? Math.max(max, n) : max;
      }
      return max;
    }, 109);
    return `DRAFT-${maxDraft + 1}`;
  };

  const getNextIssuedNumber = () => {
    const maxInv = invoices.reduce((max, inv) => {
      if (String(inv.invoiceNumber).startsWith('INV-')) {
        const n = Number(String(inv.invoiceNumber).replace('INV-', ''));
        return Number.isFinite(n) ? Math.max(max, n) : max;
      }
      return max;
    }, 2065);
    return `INV-${maxInv + 1}`;
  };

  const replaceInvoice = (invoice) => onInvoicesChange((prev) => [invoice, ...prev.filter((item) => item.id !== invoice.id)]);

  const handleSaveDraft = async (payload) => {
    const editing = formState.editingInvoice;
    try {
      if (!apiToken) {
        const invoice = editing
          ? { ...editing, ...payload, status: 'Draft' }
          : { id: `inv-${Date.now()}`, invoiceNumber: getNextDraftNumber(), ...payload, amountPaid: 0, status: 'Draft', paymentHistory: [], reminderHistory: [], timeline: [] };
        if (editing) onInvoicesChange((prev) => prev.map((item) => item.id === editing.id ? invoice : item));
        else onInvoicesChange((prev) => [invoice, ...prev]);
        setNotice(`Saved draft ${invoice.invoiceNumber}.`);
        setFormState({ isOpen: false, editingInvoice: null });
        return;
      }
      const invoice = editing
        ? await updateInvoice(apiToken, editing.id, payload)
        : await createInvoice(apiToken, { ...payload, status: 'Draft' });
      replaceInvoice(invoice);
      setNotice(`${editing ? 'Updated' : 'Saved'} draft ${invoice.invoiceNumber}.`);
      setFormState({ isOpen: false, editingInvoice: null });
    } catch (error) {
      setNotice(error.message || 'Failed to save invoice.');
    }
  };

  const handleConfirmIssueOrCancel = async (actionObj, reason) => {
    try {
      if (!apiToken) {
        const target = actionObj.target;
        if (actionObj.type === 'cancel') {
          onInvoicesChange((prev) => prev.map((item) => item.id === target.id ? { ...item, status: 'Cancelled' } : item));
          setConfirmAction(null);
          setNotice(`Cancelled invoice ${target.invoiceNumber}.`);
          return;
        }
        const invoice = actionObj.isNewForm
          ? { ...(formState.editingInvoice || {}), ...target, id: formState.editingInvoice?.id || `inv-${Date.now()}`, invoiceNumber: getNextIssuedNumber(), status: 'Issued', amountPaid: 0, paymentHistory: [], reminderHistory: [], timeline: [] }
          : { ...target, invoiceNumber: getNextIssuedNumber(), status: 'Issued' };
        if (actionObj.isNewForm && !formState.editingInvoice) onInvoicesChange((prev) => [invoice, ...prev]);
        else onInvoicesChange((prev) => prev.map((item) => item.id === invoice.id ? invoice : item));
        if (actionObj.isNewForm) setFormState({ isOpen: false, editingInvoice: null });
        setConfirmAction(null);
        setNotice(`Issued invoice ${invoice.invoiceNumber}.`);
        return;
      }
      let invoice;
      if (actionObj.type === 'cancel') {
        invoice = await updateInvoiceStatus(apiToken, actionObj.target.id, 'Cancelled', reason);
      } else if (actionObj.isNewForm) {
        const payload = actionObj.target;
        if (formState.editingInvoice) await updateInvoice(apiToken, formState.editingInvoice.id, payload);
        invoice = formState.editingInvoice
          ? await updateInvoiceStatus(apiToken, formState.editingInvoice.id, 'Issued')
          : await createInvoice(apiToken, { ...payload, status: 'Issued' });
        setFormState({ isOpen: false, editingInvoice: null });
      } else {
        invoice = await updateInvoiceStatus(apiToken, actionObj.target.id, 'Issued');
      }
      replaceInvoice(invoice);
      if (actionObj.isNewForm && !formState.editingInvoice) setSelectedInvoiceId(invoice.id);
      setConfirmAction(null);
      setNotice(actionObj.type === 'cancel' ? `Cancelled invoice ${invoice.invoiceNumber}.` : `Issued invoice ${invoice.invoiceNumber}.`);
    } catch (error) {
      setNotice(error.message || 'Failed to update invoice.');
    }
  };

  const handleRecordPayment = async (invoice, paymentInput) => {
    try {
      if (!apiToken) {
        const amountPaid = (invoice.amountPaid || 0) + paymentInput.amount;
        const status = amountPaid >= invoice.totalAmount ? 'Paid' : invoice.dueDate < getTodayDateStr() ? 'Overdue' : 'Partially Paid';
        const updated = { ...invoice, amountPaid, status, paymentHistory: [...(invoice.paymentHistory || []), { ...paymentInput, id: `pay-${Date.now()}`, isMock: true }] };
        replaceInvoice(updated);
        setPaymentTarget(null);
        setNotice(`Recorded payment on ${invoice.invoiceNumber} (${status}).`);
        return;
      }
      const updated = await recordInvoicePayment(apiToken, invoice.id, paymentInput);
      replaceInvoice(updated);
      setPaymentTarget(null);
      setNotice(`Recorded payment on ${updated.invoiceNumber} (${updated.status}).`);
    } catch (error) {
      setNotice(error.message || 'Failed to record payment.');
    }
  };

  const handleDeleteDraft = async (invoice) => {
    try {
      if (!apiToken) {
        onInvoicesChange((prev) => prev.filter((item) => item.id !== invoice.id));
        setNotice(`Deleted draft ${invoice.invoiceNumber}.`);
        return;
      }
      await deleteInvoice(apiToken, invoice.id);
      onInvoicesChange((prev) => prev.filter((item) => item.id !== invoice.id));
      setNotice(`Deleted draft ${invoice.invoiceNumber}.`);
    } catch (error) {
      setNotice(error.message || 'Failed to delete invoice.');
    }
  };

  const handleSendReminder = async (invoice) => {
    const nowLabel = formatTimestampNow();
    try {
      const updated = apiToken
        ? await queueInvoiceReminder(apiToken, invoice.id)
        : { ...invoice, reminderHistory: [...(invoice.reminderHistory || []), { timestamp: nowLabel, note: 'Overdue reminder queued.' }] };
      replaceInvoice(updated);
      setNotice(`Queued overdue reminder for ${invoice.invoiceNumber}.`);
    } catch (error) { setNotice(error.message || 'Failed to queue reminder.'); }
  };

  const handleExport = async (spec) => {
    if (!apiToken) {
      setNotice(`Finance report prepared for ${spec.startDate} to ${spec.endDate}.`);
      return;
    }
    await downloadInvoiceReport(apiToken, spec);
    setNotice(`Downloaded finance report (${spec.startDate} to ${spec.endDate}).`);
  };

  return (
    <div className="flex flex-col gap-[16px] min-w-0">
      {/* Header & Actions */}
      <section
        aria-label="Invoices and Finance header"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Invoices & Finance
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            Track client invoices, receivable balances, recorded payments, and overdue reminders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            className="inline-flex h-[38px] items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-white px-4 text-[12px] font-medium text-[#292929] hover:border-[#292929] cursor-pointer"
          >
            <IconUpload className="w-[14px] h-[14px]" />
            <span>Export Report</span>
          </button>

          <button
            type="button"
            onClick={() => setFormState({ isOpen: true, editingInvoice: null })}
            className="inline-flex h-[38px] items-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors cursor-pointer"
          >
            <IconPlus className="w-[15px] h-[15px] text-[#F5D66F]" />
            <span>Create Invoice</span>
          </button>
        </div>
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
            aria-label="Dismiss finance notice"
            className="text-[#1F4A2E] hover:opacity-75 cursor-pointer"
          >
            <IconClose className="w-[15px] h-[15px]" />
          </button>
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <section
        aria-label="Finance summary KPI cards"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Total Invoiced Amount"
          value={formatCurrencyAmount(kpis.totalInvoiced, 'INR')}
          subtitle={`${kpis.receivableCount} active receivables (${kpis.draftCount} draft excluded)`}
          tone="blue"
          icon={<IconInvoices className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('all')}
        />
        <KpiCard
          title="Payments Received"
          value={formatCurrencyAmount(kpis.paymentsReceived, 'INR')}
          subtitle="Recorded payment transactions"
          tone="green"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('Paid')}
        />
        <KpiCard
          title="Outstanding Amount"
          value={formatCurrencyAmount(kpis.outstandingAmount, 'INR')}
          subtitle="Includes current & overdue balances"
          tone="yellow"
          icon={<IconAttendance className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('Partially Paid')}
        />
        <KpiCard
          title="Overdue Amount"
          value={formatCurrencyAmount(kpis.overdueAmount, 'INR')}
          subtitle={`${kpis.overdueCount} overdue · subset of outstanding`}
          tone="rose"
          icon={<IconInvoices className="w-[18px] h-[18px]" />}
          onClick={() => setStatusFilter('Overdue')}
        />
      </section>

      {/* Search, Filters & Sort */}
      <section
        aria-label="Invoice search and filter bar"
        className="rounded-[14px] border border-[#E4E1E0] bg-white p-3.5 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0">
              <IconSearch className="w-[15px] h-[15px] text-[#6E6E6B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search invoice #, client, project, or billing notes..."
                aria-label="Search invoices"
                className="h-[38px] w-full rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] pl-9 pr-3.5 text-[12px] text-[#292929] focus:border-[#292929] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowMobileFilters((p) => !p)}
              className="lg:hidden inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-[8px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] font-medium text-[#292929] cursor-pointer"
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

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="inv-sort" className="text-[11px] font-medium text-[#666662]">
              Sort:
            </label>
            <select
              id="inv-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
            >
              <option value="newest">Newest Issued</option>
              <option value="due-asc">Due Date (Soonest)</option>
              <option value="total-desc">Highest Total</option>
              <option value="balance-desc">Highest Balance</option>
            </select>
          </div>
        </div>

        <div
          className={[
            showMobileFilters ? 'grid' : 'hidden lg:flex',
            'grid-cols-1 sm:grid-cols-3 lg:flex-wrap lg:items-center gap-2 pt-1',
          ].join(' ')}
        >
          <select
            aria-label="Filter by invoice status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Statuses</option>
            {INVOICE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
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
            className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.companyName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by date range"
            value={dateRangeFilter}
            onChange={(e) => {
              setDateRangeFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] cursor-pointer"
          >
            <option value="all">All Dates</option>
            <option value="this-month">Issued Dec 2026</option>
            <option value="last-30">Last 30 Days</option>
            <option value="overdue">Overdue Only</option>
          </select>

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

      {/* Invoice Directory Table & Pagination */}
      <InvoiceDirectoryTable
        invoices={pagedInvoices}
        totalCount={filteredAndSorted.length}
        page={safePage}
        totalPages={totalPages}
        pageSize={PAGE_SIZE}
        onPageChange={setPage}
        onSelectInvoice={(inv) => setSelectedInvoiceId(inv.id)}
        onPreviewInvoice={(inv) => setPreviewInvoice(inv)}
        onEditDraft={(inv) => setFormState({ isOpen: true, editingInvoice: inv })}
        onDeleteDraft={handleDeleteDraft}
        onIssueDraft={(inv) =>
          setConfirmAction({ type: 'issue', target: inv, isNewForm: false })
        }
        onRecordPayment={(inv) => setPaymentTarget(inv)}
        onSendReminder={handleSendReminder}
        onRequestCancel={(inv) => setConfirmAction({ type: 'cancel', target: inv })}
      />

      {/* Drawers & Modals */}
      <InvoiceFormDrawer
        isOpen={formState.isOpen}
        editingInvoice={formState.editingInvoice}
        clients={clients}
        projects={projects}
        onClose={() => setFormState({ isOpen: false, editingInvoice: null })}
        onSaveDraft={handleSaveDraft}
        onRequestIssue={(payload) =>
          setConfirmAction({ type: 'issue', target: payload, isNewForm: true })
        }
        onPreviewDraft={(payload) =>
          setPreviewInvoice({
            ...payload,
            invoiceNumber: formState.editingInvoice?.invoiceNumber || 'DRAFT (PENDING ID)',
            status: 'Draft',
            amountPaid: 0,
          })
        }
      />

      <InvoiceDetailsDrawer
        invoice={selectedInvoice}
        onClose={() => setSelectedInvoiceId(null)}
        onPreview={(inv) => setPreviewInvoice(inv)}
        onEditDraft={(inv) => {
          setSelectedInvoiceId(null);
          setFormState({ isOpen: true, editingInvoice: inv });
        }}
        onIssueDraft={(inv) =>
          setConfirmAction({ type: 'issue', target: inv, isNewForm: false })
        }
        onRecordPayment={(inv) => setPaymentTarget(inv)}
        onSendReminder={handleSendReminder}
        onRequestCancel={(inv) => setConfirmAction({ type: 'cancel', target: inv })}
      />

      <InvoicePreviewModal
        invoice={previewInvoice}
        apiToken={apiToken}
        onClose={() => setPreviewInvoice(null)}
      />

      <RecordPaymentModal
        invoice={paymentTarget}
        onClose={() => setPaymentTarget(null)}
        onRecordPayment={handleRecordPayment}
      />

      <InvoiceConfirmModal
        confirmAction={confirmAction}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleConfirmIssueOrCancel}
      />

      <FinanceExportModal
        isOpen={isExportOpen}
        clients={clients}
        onClose={() => setIsExportOpen(false)}
        onExport={handleExport}
      />
    </div>
  );
}
