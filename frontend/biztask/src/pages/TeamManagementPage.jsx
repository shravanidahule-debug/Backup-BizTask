import { useMemo, useState } from 'react';
import ToastNotification from '../components/ui/ToastNotification';
import KpiCard from '../components/dashboard/KpiCard';
import {
  IconEmployees,
  IconFilter,
  IconGrid,
  IconList,
  IconPlus,
  IconSearch,
  IconTeams,
} from '../components/icons/NavIcons';
import TeamBranchCanvas from '../components/teams/TeamBranchCanvas';
import TeamCardGrid from '../components/teams/TeamCardGrid';
import TeamConfirmModal from '../components/teams/TeamConfirmModal';
import TeamDetailsDrawer from '../components/teams/TeamDetailsDrawer';
import TeamFormDrawer from '../components/teams/TeamFormDrawer';
import TeamListView from '../components/teams/TeamListView';
import { EMPLOYEE_DEPARTMENTS } from '../data/employeeManagementData';
import {
  getTeamLead,
  getTeamMembers,
  TEAM_STATUSES,
} from '../data/teamManagementData';
import { deleteTeam as deleteTeamApi, fetchTeams, saveTeam as saveTeamApi } from '../services/teamService';
import { fetchEmployees } from '../services/employeeService';

export default function TeamManagementPage({
  role,
  currentUser = null,
  authToken = '',
  teams,
  employees,
  tasks,
  onTeamsChange,
  onEmployeesChange,
  onTasksChange,
  onOpenTaskDetails,
}) {
  const [viewMode, setViewMode] = useState('card'); // 'card' (default) | 'list'
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState(null);
  const [selectedTeamId, setSelectedTeamId] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const canManage = role === 'super_admin' || role === 'admin';

  // Summary Cards: Total Teams, Team Leads, Team Members
  const summaryStats = useMemo(() => {
    const distinctLeadIds = new Set(teams.map((t) => t.teamLeadId).filter(Boolean));
    const assignedMembersCount = employees.filter(
      (e) => e.role === 'Employee' && Boolean(e.teamId),
    ).length;

    return {
      totalTeams: teams.length,
      teamLeads: distinctLeadIds.size,
      teamMembers: assignedMembersCount,
    };
  }, [teams, employees]);

  const hasActiveFilters =
    searchQuery.trim() !== '' || departmentFilter !== 'all' || statusFilter !== 'all';

  const activeFilterCount = [
    departmentFilter !== 'all',
    statusFilter !== 'all',
  ].filter(Boolean).length;

  const filteredTeams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teams.filter((team) => {
      if (departmentFilter !== 'all' && team.department !== departmentFilter) return false;
      if (statusFilter !== 'all' && team.status !== statusFilter) return false;

      if (q) {
        const lead = getTeamLead(team, employees);
        const members = getTeamMembers(team, employees);
        const hay = [
          team.name,
          team.department,
          team.description,
          lead?.fullName || '',
          ...members.map((m) => m.fullName),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [teams, employees, searchQuery, departmentFilter, statusFilter]);

  const selectedTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) || null,
    [teams, selectedTeamId],
  );

  const handleClearFilters = () => {
    setSearchQuery('');
    setDepartmentFilter('all');
    setStatusFilter('all');
  };

  const handleSaveTeam = async (formData) => {
    if (!authToken) {
      setFeedback({ type: 'error', message: 'Sign in again before saving team members.' });
      return;
    }
    const isEditing = Boolean(editingTeam);
    const nextNum = teams.reduce((max, team) => {
      const parsed = Number(String(team.id).replace('team-', ''));
      return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
    }, 8) + 1;
    const newTeamId = `team-${nextNum}`;
    const memberIds = [...new Set((formData.memberIds || []).map((id) => String(id).trim()).filter(Boolean))];
    const payload = {
      ...(!isEditing ? { id: newTeamId } : {}),
      name: formData.name,
      department: formData.department,
      teamLeadId: formData.teamLeadId,
      description: formData.description,
      status: formData.status,
      memberIds,
    };

    try {
      await saveTeamApi(authToken, payload, isEditing ? editingTeam.id : null);
      const [savedTeams, savedEmployees] = await Promise.all([
        fetchTeams(authToken),
        fetchEmployees(authToken),
      ]);
      onTeamsChange(savedTeams);
      onEmployeesChange(savedEmployees);
      setFeedback({
        type: 'success',
        message: isEditing
          ? `${formData.name} updated and member assignments saved.`
          : `Team "${formData.name}" created with ${memberIds.length} member(s).`,
      });
      setIsFormOpen(false);
      setEditingTeam(null);
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || 'Failed to save team members.' });
    }
  };

  const handleConfirmChangeLead = (teamId, nextLeadId) => {
    const team = teams.find((t) => t.id === teamId);
    const nextLead = employees.find((e) => e.id === nextLeadId);
    if (!team || !nextLead) return;

    onTeamsChange((prev) =>
      prev.map((t) => (t.id === teamId ? { ...t, teamLeadId: nextLeadId } : t)),
    );

    onEmployeesChange((prev) =>
      prev.map((emp) => {
        if (emp.teamId === teamId && emp.role === 'Employee') {
          return {
            ...emp,
            reportingManagerId: nextLead.id,
            reportingManagerName: nextLead.fullName,
          };
        }
        return emp;
      }),
    );

    // Update non-completed tasks linked to this team without deleting any task
    if (onTasksChange) {
      const memberNames = new Set(
        employees.filter((e) => e.teamId === teamId).map((e) => e.fullName),
      );
      onTasksChange((prev) =>
        prev.map((task) => {
          const belongs =
            task.teamId === teamId ||
            (task.department === team.department &&
              task.assignedEmployee &&
              memberNames.has(task.assignedEmployee));
          if (belongs && task.status !== 'Completed') {
            return { ...task, teamLeadName: nextLead.fullName };
          }
          return task;
        }),
      );
    }

    setConfirmModal(null);
    setFeedback({
      type: 'success',
      message: `${nextLead.fullName} is now the Team Lead for ${team.name}.`,
    });
  };

  const handleConfirmToggleStatus = (teamId, nextStatus) => {
    const team = teams.find((t) => t.id === teamId);
    if (!team) return;

    onTeamsChange((prev) =>
      prev.map((t) => (t.id === teamId ? { ...t, status: nextStatus } : t)),
    );
    setConfirmModal(null);
    setFeedback({
      type: 'success',
      message: `${team.name} marked ${nextStatus}. Existing employee accounts and tasks preserved.`,
    });
  };

  const handleConfirmAddMember = async (teamId, employeeId) => {
    const team = teams.find((t) => t.id === teamId);
    const emp = employees.find((e) => e.id === employeeId);
    if (!team || !emp) return;

    if (team.memberIds?.includes(employeeId) || emp.teamId === teamId || emp.id === team.teamLeadId) {
      setConfirmModal(null);
      setFeedback({
        type: 'error',
        message: `${emp.fullName} is already assigned to ${team.name}.`,
      });
      return;
    }
    if (emp.teamId && emp.teamId !== teamId) {
      setFeedback({ type: 'error', message: `${emp.fullName} already belongs to another team.` });
      return;
    }
    if (!authToken) {
      setFeedback({ type: 'error', message: 'Sign in again before adding team members.' });
      return;
    }
    const memberIds = [...new Set([...(team.memberIds || []), employeeId])].filter((id) => id !== team.teamLeadId);
    try {
      await saveTeamApi(authToken, {
        name: team.name,
        department: team.department,
        teamLeadId: team.teamLeadId,
        description: team.description,
        status: team.status,
        memberIds,
      }, team.id);
      const [savedTeams, savedEmployees] = await Promise.all([fetchTeams(authToken), fetchEmployees(authToken)]);
      onTeamsChange(savedTeams);
      onEmployeesChange(savedEmployees);
      setConfirmModal(null);
      setFeedback({ type: 'success', message: `${emp.fullName} added to ${team.name}.` });
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || `Failed to add ${emp.fullName} to ${team.name}.` });
    }
  };

  const handleConfirmRemoveMember = (teamId, employeeId) => {
    const team = teams.find((t) => t.id === teamId);
    const emp = employees.find((e) => e.id === employeeId);
    if (!team || !emp) return;

    onEmployeesChange((prev) =>
      prev.map((item) =>
        item.id === employeeId
          ? { ...item, teamId: '', teamName: 'Unassigned' }
          : item,
      ),
    );
    setConfirmModal(null);
    setFeedback({
      type: 'success',
      message: `${emp.fullName} removed from ${team.name}. Employee account and task history preserved.`,
    });
  };

  const handleConfirmDeleteTeam = async (teamId) => {
    const team = teams.find((t) => t.id === teamId);
    if (!team) return;

    if (authToken) {
      try {
        await deleteTeamApi(authToken, team.id);
      } catch (err) {
        setFeedback({ type: 'error', message: err?.message || 'Failed to delete team.' });
        setConfirmModal(null);
        return;
      }
    }

    onTeamsChange((prev) => prev.filter((t) => t.id !== team.id));
    onEmployeesChange((prev) =>
      prev.map((item) =>
        item.teamId === team.id
          ? { ...item, teamId: '', teamName: 'Unassigned' }
          : item,
      ),
    );
    if (selectedTeamId === team.id) setSelectedTeamId(null);
    setConfirmModal(null);
    setFeedback({
      type: 'success',
      message: `Deleted team branch "${team.name}".`,
    });
  };

  return (
    <div className="flex flex-col gap-[16px]">
      {/* 1. Heading & Create Team */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[22px] sm:text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[#292929]">
            Team Management
          </h2>
          <p className="mt-1 text-[12px] text-[#666662]">
            Organize department teams, assign Team Leads, and monitor shared task delivery.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => {
              setEditingTeam(null);
              setIsFormOpen(true);
            }}
            className="inline-flex h-[38px] shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#292929] px-4 text-[12px] font-medium text-white hover:bg-[#3A3A3A] transition-colors duration-150 cursor-pointer"
          >
            <IconPlus className="w-[15px] h-[15px] text-[#F5D66F]" />
            <span>Create Team</span>
          </button>
        )}
      </section>

      {/* Feedback Toast */}
      <ToastNotification feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* 2. Summary Cards (Total Teams, Team Leads, Team Members) */}
      <section
        aria-label="Team summary metrics"
        className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]"
      >
        <KpiCard
          title="Total Teams"
          value={summaryStats.totalTeams}
          subtitle="Structured across departments"
          tone="blue"
          icon={<IconTeams className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Team Leads"
          value={summaryStats.teamLeads}
          subtitle="Leading active team queues"
          tone="lavender"
          icon={<IconEmployees className="w-[18px] h-[18px]" />}
        />
        <KpiCard
          title="Team Members"
          value={summaryStats.teamMembers}
          subtitle="Employees assigned to teams"
          tone="yellow"
          icon={<IconTeams className="w-[18px] h-[18px]" />}
        />
      </section>

      {/* 3. Search, Filters & Card/List Toggle */}
      <section
        aria-label="Team filters and view mode"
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
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by team name, department, or Team Lead..."
              aria-label="Search teams"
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

            <div
              role="group"
              aria-label="Team view mode"
              className="inline-flex h-[38px] items-center rounded-[24px] border border-[#E4E1E0] bg-[#F8F8F6] p-1"
            >
              <button
                type="button"
                onClick={() => setViewMode('card')}
                aria-pressed={viewMode === 'card'}
                className={[
                  'inline-flex h-[28px] items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium transition-colors duration-150 cursor-pointer',
                  viewMode === 'card'
                    ? 'bg-[#292929] text-white'
                    : 'text-[#52524E] hover:text-[#292929]',
                ].join(' ')}
              >
                <IconGrid />
                <span>Cards</span>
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
            'grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1',
          ].join(' ')}
        >
          <select
            aria-label="Filter teams by department"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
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
            aria-label="Filter teams by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-[36px] rounded-[14px] border border-[#E4E1E0] bg-[#F8F8F6] px-3 text-[12px] text-[#292929] focus:border-[#292929] focus:outline-none cursor-pointer"
          >
            <option value="all">All Statuses</option>
            {TEAM_STATUSES.map((st) => (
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

      {/* 4. Super Admin Canvas Branches / Team Cards (default) or List View */}
      {viewMode === 'card' ? (
        role === 'super_admin' ? (
          <TeamBranchCanvas
            teams={filteredTeams}
            employees={employees}
            currentUser={currentUser}
            onViewTeam={(team) => setSelectedTeamId(team.id)}
            onAddBranch={() => {
              setEditingTeam(null);
              setIsFormOpen(true);
            }}
            onChangeTeamLead={(team) =>
              setConfirmModal({ type: 'change-lead', team })
            }
            onAddMember={(team, employee) =>
              handleConfirmAddMember(team, employee)
            }
            onClearFilters={handleClearFilters}
          />
        ) : (
          <TeamCardGrid
            teams={filteredTeams}
            employees={employees}
            tasks={tasks}
            onViewTeam={(team) => setSelectedTeamId(team.id)}
            onEditTeam={(team) => {
              setEditingTeam(team);
              setIsFormOpen(true);
            }}
            onChangeTeamLead={(team) =>
              setConfirmModal({ type: 'change-lead', team })
            }
            onToggleTeamStatus={(team) =>
              setConfirmModal({ type: 'toggle-status', team })
            }
            onClearFilters={handleClearFilters}
          />
        )
      ) : (
        <TeamListView
          teams={filteredTeams}
          employees={employees}
          tasks={tasks}
          onViewTeam={(team) => setSelectedTeamId(team.id)}
          onEditTeam={(team) => {
            setEditingTeam(team);
            setIsFormOpen(true);
          }}
          onClearFilters={handleClearFilters}
        />
      )}

      {/* Create / Edit Team Drawer */}
      <TeamFormDrawer
        isOpen={isFormOpen}
        editingTeam={editingTeam}
        teams={teams}
        employees={employees}
        onClose={() => {
          setIsFormOpen(false);
          setEditingTeam(null);
        }}
        onSave={handleSaveTeam}
      />

      {/* Team Details Drawer */}
      <TeamDetailsDrawer
        team={selectedTeam}
        employees={employees}
        tasks={tasks}
        onClose={() => setSelectedTeamId(null)}
        onEditTeam={(team) => {
          setSelectedTeamId(null);
          setEditingTeam(team);
          setIsFormOpen(true);
        }}
        onRequestChangeLead={(team) =>
          setConfirmModal({ type: 'change-lead', team })
        }
        onRequestToggleStatus={(team) =>
          setConfirmModal({ type: 'toggle-status', team })
        }
        onRequestDeleteTeam={(team) =>
          setConfirmModal({ type: 'delete-team', team })
        }
        onRequestAddMember={(team, employee) =>
          setConfirmModal({ type: 'add-member', team, employee })
        }
        onRequestRemoveMember={(team, employee) =>
          setConfirmModal({ type: 'remove-member', team, employee })
        }
        onOpenTaskDetails={(task) => {
          setSelectedTeamId(null);
          onOpenTaskDetails(task.id);
        }}
      />

      {/* Confirmation Modals */}
      <TeamConfirmModal
        modalState={confirmModal}
        employees={employees}
        onCancel={() => setConfirmModal(null)}
        onConfirmChangeLead={handleConfirmChangeLead}
        onConfirmToggleStatus={handleConfirmToggleStatus}
        onConfirmAddMember={handleConfirmAddMember}
        onConfirmRemoveMember={handleConfirmRemoveMember}
        onConfirmDeleteTeam={handleConfirmDeleteTeam}
      />
    </div>
  );
}
