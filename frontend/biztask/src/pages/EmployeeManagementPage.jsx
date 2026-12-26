import { useMemo, useState } from 'react';
import ToastNotification from '../components/ui/ToastNotification';
import KpiCard from '../components/dashboard/KpiCard';
import EmployeeConfirmModal from '../components/employees/EmployeeConfirmModal';
import EmployeeDirectoryTable from '../components/employees/EmployeeDirectoryTable';
import EmployeeFormDrawer from '../components/employees/EmployeeFormDrawer';
import EmployeeProfileDrawer from '../components/employees/EmployeeProfileDrawer';
import {
  IconCheckCircle,
  IconEmployees,
  IconFilter,
  IconPlus,
  IconSearch,
  IconTeams,
  IconUser,
} from '../components/icons/NavIcons';
import {
  ACCOUNT_STATUSES,
  canModifyEmployeeAccount,
  DIRECTORY_ROLE_FILTERS,
  EMPLOYEE_DEPARTMENTS,
} from '../data/employeeManagementData';
import {
  createEmployee as createEmployeeApi,
  updateEmployee as updateEmployeeApi,
  updateEmployeeRole as updateEmployeeRoleApi,
  updateEmployeeStatus as updateEmployeeStatusApi,
} from '../services/employeeService';

const PAGE_SIZE = 6;

export default function EmployeeManagementPage({
  role,
  authToken = '',
  isLoadingEmployees = false,
  employeesLoadError = '',
  employees: externalEmployees,
  onEmployeesChange,
  teams,
  sharedTasks = [],
  submittedReportsByKey = {},
}) {
  const [localEmployees, setLocalEmployees] = useState([]);
  const employees = externalEmployees ?? localEmployees;
  const setEmployees = onEmployeesChange ?? setLocalEmployees;
  const [isMutating, setIsMutating] = useState(false);

  // Search, Filters & Sort
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name-asc');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);

  // Drawers & Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null);

  // Feedback
  const [feedback, setFeedback] = useState(null);

  const canCreate = role === 'super_admin' || role === 'admin';
  const actorRoleLabel = role === 'admin' ? 'Admin' : 'Super Admin';

  const kpis = useMemo(() => {
    return {
      total: employees.length,
      active: employees.filter((e) => e.status === 'Active').length,
      inactive: employees.filter((e) => e.status === 'Inactive').length,
      teamLeads: employees.filter((e) => e.role === 'Team Lead').length,
    };
  }, [employees]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    departmentFilter !== 'all' ||
    roleFilter !== 'all' ||
    statusFilter !== 'all';

  const activeFilterCount = [
    departmentFilter !== 'all',
    roleFilter !== 'all',
    statusFilter !== 'all',
  ].filter(Boolean).length;

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = employees.filter((emp) => {
      if (departmentFilter !== 'all' && emp.department !== departmentFilter) return false;
      if (roleFilter !== 'all' && emp.role !== roleFilter) return false;
      if (statusFilter !== 'all' && emp.status !== statusFilter) return false;

      if (q) {
        const hay = [
          emp.fullName,
          emp.id,
          emp.email,
          emp.designation,
          emp.department,
          emp.teamName,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name-asc') return a.fullName.localeCompare(b.fullName);
      if (sortBy === 'joined-desc') return (b.joiningDate || '').localeCompare(a.joiningDate || '');
      if (sortBy === 'joined-asc') return (a.joiningDate || '').localeCompare(b.joiningDate || '');
      if (sortBy === 'id-asc') return a.id.localeCompare(b.id);
      return 0;
    });
  }, [employees, searchQuery, departmentFilter, roleFilter, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedEmployees = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAndSorted.slice(start, start + PAGE_SIZE);
  }, [filteredAndSorted, safePage]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmployeeId) || null,
    [employees, selectedEmployeeId],
  );

  const handleClearFilters = () => {
    setSearchQuery('');
    setDepartmentFilter('all');
    setRoleFilter('all');
    setStatusFilter('all');
    setPage(1);
  };

  const handleSaveEmployee = async (formData) => {
    if (isMutating) return;

    if (editingEmployee) {
      if (!canModifyEmployeeAccount(role, editingEmployee, 'edit')) {
        setFeedback({
          type: 'error',
          message: 'Protected account cannot be modified.',
        });
        setIsFormOpen(false);
        setEditingEmployee(null);
        return;
      }

      if (authToken) {
        setIsMutating(true);
        try {
          const updated = await updateEmployeeApi(authToken, editingEmployee.id, formData);
          setEmployees((prev) =>
            prev.map((emp) => (emp.id === updated.id ? updated : emp)),
          );
          setFeedback({
            type: 'success',
            message: `${updated.id} (${updated.fullName}) updated successfully.`,
          });
          setIsFormOpen(false);
          setEditingEmployee(null);
        } catch (err) {
          setFeedback({
            type: 'error',
            message: err.message || 'Failed to update employee.',
          });
        } finally {
          setIsMutating(false);
        }
        return;
      }

      setEmployees((prev) =>
        prev.map((emp) =>
          emp.id === editingEmployee.id
            ? {
                ...emp,
                ...formData,
                recentActivity: [
                  {
                    id: `ea-${Date.now()}`,
                    title: 'Profile details updated',
                    detail: `Department: ${formData.department} · Role: ${formData.role}`,
                    timestamp: 'Just now',
                  },
                  ...(emp.recentActivity || []),
                ],
              }
            : emp,
        ),
      );
      setFeedback({
        type: 'success',
        message: `${editingEmployee.id} (${formData.fullName}) updated successfully.`,
      });
    } else {
      if (authToken) {
        setIsMutating(true);
        try {
          const created = await createEmployeeApi(authToken, formData);
          setEmployees((prev) => [created, ...prev]);
          setFeedback({
            type: created.emailDelivery?.sent ? 'success' : 'error',
            message: created.emailDelivery?.sent
              ? `${created.id} (${created.fullName}) was saved and the welcome email was sent.`
              : `${created.id} (${created.fullName}) was saved, but the welcome email could not be sent. Please check email settings or try again.`,
          });
          setIsFormOpen(false);
          setEditingEmployee(null);
        } catch (err) {
          setFeedback({
            type: 'error',
            message: err.message || 'Failed to add employee.',
          });
        } finally {
          setIsMutating(false);
        }
        return;
      }

      const newEmployee = {
        ...formData,
        status: 'Active',
        responsibilities: [
          `Assigned to ${formData.teamName} (${formData.department}).`,
        ],
        taskMetrics: { totalAssigned: 0, completed: 0, pending: 0, overdue: 0 },
        monthlyAttendance: {
          monthLabel: 'December 2026',
          present: 0,
          absent: 0,
          leave: 0,
          halfDay: 0,
          wfh: 0,
        },
        recentActivity: [
          {
            id: `ea-${Date.now()}`,
            title: `Account created by ${actorRoleLabel}`,
            detail: 'Awaiting welcome email delivery and first-login password setup',
            timestamp: 'Just now',
          },
        ],
      };

      setEmployees((prev) => [newEmployee, ...prev]);
      setFeedback({
        type: 'success',
        message: `${newEmployee.id} (${newEmployee.fullName}) created.`,
      });
    }

    setIsFormOpen(false);
    setEditingEmployee(null);
  };

  const handleConfirmStatusToggle = async (employeeId, nextStatus) => {
    const target = employees.find((e) => e.id === employeeId);
    if (!canModifyEmployeeAccount(role, target, 'toggle-status')) {
      setFeedback({
        type: 'error',
        message: 'Protected Super Admin / Admin accounts cannot be deactivated.',
      });
      setConfirmModal(null);
      return;
    }

    if (authToken) {
      setIsMutating(true);
      try {
        const updated = await updateEmployeeStatusApi(authToken, employeeId, nextStatus);
        setEmployees((prev) =>
          prev.map((emp) => (emp.id === updated.id ? updated : emp)),
        );
        setFeedback({
          type: 'success',
          message: `${updated.fullName} (${updated.id}) is now ${updated.status}.`,
        });
      } catch (err) {
        setFeedback({
          type: 'error',
          message: err.message || 'Failed to update employee status.',
        });
      } finally {
        setConfirmModal(null);
        setIsMutating(false);
      }
      return;
    }

    setEmployees((prev) =>
      prev.map((emp) =>
        emp.id === employeeId
          ? {
              ...emp,
              status: nextStatus,
              recentActivity: [
                {
                  id: `ea-${Date.now()}`,
                  title: `Account ${nextStatus === 'Active' ? 'activated' : 'deactivated'}`,
                  detail: `Status updated by ${actorRoleLabel}`,
                  timestamp: 'Just now',
                },
                ...(emp.recentActivity || []),
              ],
            }
          : emp,
      ),
    );
    setConfirmModal(null);
    setFeedback({
      type: 'success',
      message: `${target.fullName} (${target.id}) is now ${nextStatus}.`,
    });
  };

  const handleConfirmRoleChange = async (employeeId, nextRole) => {
    const target = employees.find((e) => e.id === employeeId);
    if (!canModifyEmployeeAccount(role, target, 'change-role')) {
      setFeedback({
        type: 'error',
        message: 'Protected Super Admin / Admin accounts cannot be modified.',
      });
      setConfirmModal(null);
      return;
    }

    if (authToken) {
      setIsMutating(true);
      try {
        const updated = await updateEmployeeRoleApi(authToken, employeeId, nextRole);
        setEmployees((prev) =>
          prev.map((emp) => (emp.id === updated.id ? updated : emp)),
        );
        setFeedback({
          type: 'success',
          message: `${updated.fullName} (${updated.id}) role updated to ${updated.role}.`,
        });
      } catch (err) {
        setFeedback({
          type: 'error',
          message: err.message || 'Failed to update employee role.',
        });
      } finally {
        setConfirmModal(null);
        setIsMutating(false);
      }
      return;
    }

    setEmployees((prev) =>
      prev.map((emp) =>
        emp.id === employeeId
          ? {
              ...emp,
              role: nextRole,
              reportingManagerName:
                nextRole === 'Team Lead' ? 'Organization Admin' : emp.reportingManagerName,
              recentActivity: [
                {
                  id: `ea-${Date.now()}`,
                  title: `Role changed to ${nextRole}`,
                  detail: `Operational role updated by ${actorRoleLabel}`,
                  timestamp: 'Just now',
                },
                ...(emp.recentActivity || []),
              ],
            }
          : emp,
      ),
    );
    setConfirmModal(null);
    setFeedback({
      type: 'success',
      message: `${target.fullName} (${target.id}) role updated to ${nextRole}.`,
    });
  };

  return (
    <div className="flex flex-col gap-[16px]">
      {/* 1. Heading & Add Employee Action */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Employee Management
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            Manage employee directory, roles, team structures, and account access.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setEditingEmployee(null);
              setIsFormOpen(true);
            }}
            className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors duration-150 cursor-pointer"
          >
            <IconPlus className="w-[15px] h-[15px] text-[#F5D66F]" />
            <span>Add Employee</span>
          </button>
        )}
      </section>

      {/* Load Error / Loading Banner */}
      {employeesLoadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E6B8B8] bg-[#FBE4E4] px-4 py-2.5 text-[#8E2A2A]"
        >
          <p className="text-[12px] font-medium">{employeesLoadError}</p>
        </div>
      )}

      {isLoadingEmployees && (
        <div
          role="status"
          className="rounded-[14px] border border-[#E4E1E0] bg-white px-4 py-2.5 text-[12px] text-[#666662]"
        >
          Loading employee directory...
        </div>
      )}

      {/* Feedback Toast */}
      <ToastNotification feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* 2. KPI Summary Cards */}
      <section
        aria-label="Employee summary metrics"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-[16px]"
      >
        <KpiCard
          title="Total Employees"
          value={kpis.total}
          subtitle="All directory accounts"
          tone="blue"
          icon={<IconEmployees className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Active Employees"
          value={kpis.active}
          subtitle="Enabled portal accounts"
          tone="lavender"
          icon={<IconCheckCircle className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Inactive Employees"
          value={kpis.inactive}
          subtitle="Deactivated or on hold"
          tone="yellow"
          icon={<IconUser className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Team Leads"
          value={kpis.teamLeads}
          subtitle="Active department leads"
          tone="beige"
          icon={<IconTeams className="w-[18px] h-[18px]" />}
        />
      </section>

      {/* 3. Search, Filters & Sort */}
      <section
        aria-label="Employee directory filters"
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
              placeholder="Search by name, employee ID, email, or designation..."
              aria-label="Search employees"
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
              aria-label="Sort employees"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              className="h-[38px] rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 text-[12px] font-medium text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
            >
              <option value="name-asc">Sort: Name (A &rarr; Z)</option>
              <option value="joined-desc">Sort: Joining Date (Newest)</option>
              <option value="joined-asc">Sort: Joining Date (Oldest)</option>
              <option value="id-asc">Sort: Employee ID</option>
            </select>
          </div>
        </div>

        <div
          className={[
            showMobileFilters ? 'grid' : 'hidden md:grid',
            'grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 pt-1',
          ].join(' ')}
        >
          <select
            aria-label="Filter by department"
            value={departmentFilter}
            onChange={(e) => {
              setDepartmentFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Departments</option>
            {EMPLOYEE_DEPARTMENTS.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Roles</option>
            {DIRECTORY_ROLE_FILTERS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by account status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Statuses</option>
            {ACCOUNT_STATUSES.map((st) => (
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

      {/* 4. Employee Directory */}
      <EmployeeDirectoryTable
        employees={paginatedEmployees}
        totalFilteredCount={filteredAndSorted.length}
        page={safePage}
        totalPages={totalPages}
        pageSize={PAGE_SIZE}
        onPageChange={setPage}
        actorRole={role}
        onViewProfile={(emp) => setSelectedEmployeeId(emp.id)}
        onEditEmployee={(emp) => {
          setEditingEmployee(emp);
          setIsFormOpen(true);
        }}
        onRequestRoleChange={(emp) =>
          setConfirmModal({ type: 'change-role', employee: emp })
        }
        onRequestToggleStatus={(emp) =>
          setConfirmModal({ type: 'toggle-status', employee: emp })
        }
        onClearFilters={handleClearFilters}
      />

      {/* Add / Edit Employee Drawer */}
      <EmployeeFormDrawer
        isOpen={isFormOpen}
        editingEmployee={editingEmployee}
        employees={employees}
        teams={teams}
        onClose={() => {
          setIsFormOpen(false);
          setEditingEmployee(null);
        }}
        onSave={handleSaveEmployee}
      />

      {/* Employee Profile Drawer */}
      <EmployeeProfileDrawer
        employee={selectedEmployee}
        tasks={sharedTasks}
        submittedReportsByKey={submittedReportsByKey}
        actorRole={role}
        onClose={() => setSelectedEmployeeId(null)}
        onEdit={(emp) => {
          setSelectedEmployeeId(null);
          setEditingEmployee(emp);
          setIsFormOpen(true);
        }}
      />

      {/* Account Deactivation & Role Change Confirmation Modal */}
      <EmployeeConfirmModal
        modalState={confirmModal}
        onCancel={() => setConfirmModal(null)}
        onConfirmStatusToggle={handleConfirmStatusToggle}
        onConfirmRoleChange={handleConfirmRoleChange}
      />
    </div>
  );
}
