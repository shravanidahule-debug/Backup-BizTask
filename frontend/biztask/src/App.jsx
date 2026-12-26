import { useEffect, useState } from 'react';
import { getTodayDateStr } from './utils/dateTime';
import DashboardLayout from './components/layout/DashboardLayout';
import ToastNotification from './components/ui/ToastNotification';
import ModulePlaceholder from './components/placeholders/ModulePlaceholder';
import {
  buildPortalPath,
  getPortalHomePath,
  getPortalNavigation,
  parsePortalPathname,
  PORTAL_ROLES,
  resolveAuthenticatedPortalRoute,
} from './config/navigation';
import {
  canNavigateRelatedModule,
} from './data/activityLogsData';
import {
  INITIAL_NOTIFICATION_PREFERENCES,
  INITIAL_ORGANIZATION_SETTINGS,
} from './data/settingsNotificationsData';
import { fetchClientGrowthMetrics } from './services/growthAnalyticsService';
import { fetchInvoices } from './services/invoiceService';
import { fetchActivityLogs } from './services/activityLogService';
import { buildInitials } from './data/employeeManagementData';
import {
  getCreatablePortalRoles,
  getNextLinkedEmployeeId,
  getNextUserAccountId,
  getPortalRedirectMetadata,
  isProtectedPortalAccount,
  syncAccountsWithClients,
  syncAccountsWithEmployees,
} from './data/userAccessData';
import ActivityLogsPage from './pages/ActivityLogsPage';
import AttendanceLeavePage from './pages/AttendanceLeavePage';
import ClientDashboard from './pages/ClientDashboard';
import ClientGrowthPage from './pages/ClientGrowthPage';
import ClientInvoicesPage from './pages/ClientInvoicesPage';
import ClientManagementPage from './pages/ClientManagementPage';
import ClientReviewsPage from './pages/ClientReviewsPage';
import ClientWorkRequestsPage from './pages/ClientWorkRequestsPage';
import ContentCalendarPage from './pages/ContentCalendarPage';
import EmployeeAttendancePage from './pages/EmployeeAttendancePage';
import EmployeeDailyReportPage from './pages/EmployeeDailyReportPage';
import EmployeeDashboard from './pages/EmployeeDashboard';
import EmployeeManagementPage from './pages/EmployeeManagementPage';
import EmployeeMyTeamPage from './pages/EmployeeMyTeamPage';
import EmployeeSubmissionsPage from './pages/EmployeeSubmissionsPage';
import GrowthAnalyticsPage from './pages/GrowthAnalyticsPage';
import InvoicesFinancePage from './pages/InvoicesFinancePage';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import {
  loginUser,
  fetchCurrentUser,
  fetchPortalUsers,
  deletePortalUser,
  changeUserPassword,
  setupAccountPassword,
} from './services/authService';
import { createEmployee as createEmployeeApi, fetchEmployees, resendEmployeeInvite as resendEmployeeInviteApi } from './services/employeeService';
import { fetchClientRecords, saveClientRecord } from './services/clientService';
import {
  fetchAdminClientWorkRequests,
  fetchClientWorkRequests,
  fetchScopedClientWorkRequests,
} from './services/clientWorkRequestService';
import { fetchLeads } from './services/leadService';
import { fetchMeetings } from './services/meetingService';
import { fetchContentItems } from './services/contentService';
import { fetchAuthorizedAttendance, fetchMyAttendance } from './services/attendanceService';
import { fetchAllDailyReports } from './services/dailyReportService';
import {
  connectSocket,
  disconnectSocket,
  onSocketStatusChange,
  subscribeDomainEvents,
} from './services/socketService';
import { fetchTasks } from './services/taskService';
import { fetchTeams } from './services/teamService';
import { fetchProjects } from './services/projectService';
import { deleteNotification as deleteNotificationApi, fetchMySettings, fetchNotifications, fetchUnreadNotificationCount, mapNotification, markNotificationsRead, saveMySettings, updateNotificationRead } from './services/settingsNotificationService';
import MeetingsPage from './pages/MeetingsPage';
import MyTasksPage from './pages/MyTasksPage';
import MyTeamPage from './pages/MyTeamPage';
import ReviewsReportsPage from './pages/ReviewsReportsPage';
import SalesPipelinePage from './pages/SalesPipelinePage';
import SettingsPage from './pages/SettingsPage';
import SuperAdminDashboard from './pages/SuperAdminDashboard';
import TaskManagementPage from './pages/TaskManagementPage';
import TeamAnalyticsPage from './pages/TeamAnalyticsPage';
import TeamDailyReportsPage from './pages/TeamDailyReportsPage';
import TeamLeadDashboard from './pages/TeamLeadDashboard';
import TeamManagementPage from './pages/TeamManagementPage';
import TeamProjectsClientsPage from './pages/TeamProjectsClientsPage';
import TeamTaskReviewsPage from './pages/TeamTaskReviewsPage';
import TeamTasksPage from './pages/TeamTasksPage';

const PROFILE_VIEW_ID = '__profile__';

function readBackendSession() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('biztask_session');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.token ? parsed : null;
  } catch {
    return null;
  }
}

function getInitialPortalState(authenticatedSession = null) {
  const effectiveSession = authenticatedSession;
  if (typeof window === 'undefined') {
    const role = effectiveSession?.role || PORTAL_ROLES.SUPER_ADMIN;
    return {
      viewType: effectiveSession?.role ? 'portal' : 'landing',
      initialRole: role,
      initialItemId: effectiveSession?.mustChangePassword ? 'settings' : 'dashboard',
      unauthorizedRoute: false,
    };
  }
  const parsed = parsePortalPathname(window.location.pathname, PORTAL_ROLES.SUPER_ADMIN);
  if (effectiveSession?.token) {
    const role = Object.values(PORTAL_ROLES).includes(effectiveSession.role)
      ? effectiveSession.role
      : PORTAL_ROLES.SUPER_ADMIN;
    const resolved = resolveAuthenticatedPortalRoute(window.location.pathname, role);
    return {
      viewType: effectiveSession.mustChangePassword ? 'login' : 'portal',
      initialRole: role,
      initialItemId: effectiveSession.mustChangePassword ? 'settings' : resolved.itemId,
      attendanceInitialTab: resolved.attendanceInitialTab,
      unauthorizedRoute: resolved.unauthorizedRoute,
    };
  }
  if (parsed.viewType === 'landing' || parsed.viewType === 'login' || parsed.viewType === 'not-found') {
    return {
      viewType: parsed.viewType,
      initialRole: effectiveSession?.role || parsed.routePortalRole || PORTAL_ROLES.SUPER_ADMIN,
      initialItemId: 'dashboard',
      unauthorizedRoute: false,
    };
  }
  if (parsed.routePortalRole) {
    return { viewType: 'login', initialRole: parsed.routePortalRole, initialItemId: 'dashboard', unauthorizedRoute: false };
  }
  return {
    viewType: 'login',
    initialRole: PORTAL_ROLES.SUPER_ADMIN,
    initialItemId: 'dashboard',
    unauthorizedRoute: false,
  };
}

export default function App({ authenticatedSession = null, onSessionLogout = null }) {
  const [backendSession, setBackendSession] = useState(
    () => authenticatedSession || readBackendSession(),
  );
  const hasBackendSession = Boolean(backendSession?.token);
  const [syncGeneration, setSyncGeneration] = useState(0);
  const [socketStatus, setSocketStatus] = useState('disconnected');
  const [isSessionRestoring, setIsSessionRestoring] = useState(() => Boolean((authenticatedSession || readBackendSession())?.token));
  const [sessionRestoreError, setSessionRestoreError] = useState('');
  const [pendingPasswordSession, setPendingPasswordSession] = useState(null);
  const [sessionRestoreAttempt, setSessionRestoreAttempt] = useState(0);
  const [apiSettings, setApiSettings] = useState(null);
  const [apiNotifications, setApiNotifications] = useState(null);
  const [notificationUnreadCount, setNotificationUnreadCount] = useState(0);
  const [settingsApiError, setSettingsApiError] = useState('');
  const [settingsApiLoading, setSettingsApiLoading] = useState(false);
  const [initialPortal] = useState(() =>
    getInitialPortalState(authenticatedSession || readBackendSession()),
  );
  const [viewType, setViewType] = useState(initialPortal.viewType);
  const [activeRole, setActiveRole] = useState(initialPortal.initialRole);
  const [routeGuardNotice, setRouteGuardNotice] = useState(initialPortal.unauthorizedRoute);
  const [onboardingInviteFeedback, setOnboardingInviteFeedback] = useState(null);
  const { portalLabel, items: navItems } = getPortalNavigation(activeRole);

  const [activeItemId, setActiveItemId] = useState(initialPortal.initialItemId);
  const [searchQuery, setSearchQuery] = useState('');
  const [sharedClients, setSharedClients] = useState([]);
  const [usersByRole, setUsersByRole] = useState({});
  const PORTAL_ROLE_TITLES = {
    [PORTAL_ROLES.SUPER_ADMIN]: 'Super Admin',
    [PORTAL_ROLES.ADMIN]: 'Admin',
    [PORTAL_ROLES.TEAM_LEAD]: 'Team Lead',
    [PORTAL_ROLES.EMPLOYEE]: 'Employee',
    [PORTAL_ROLES.CLIENT]: 'Client',
  };
  const baseUser = usersByRole[activeRole] || {
    id: '',
    name: '',
    email: '',
    role: activeRole,
    roleTitle: PORTAL_ROLE_TITLES[activeRole] || 'User',
    initials: 'BZ',
  };
  const currentUser = {
    ...baseUser,
    ...(backendSession?.user || {}),
    ...(apiSettings?.profile || {}),
    roleTitle: PORTAL_ROLE_TITLES[activeRole] || baseUser.roleTitle || 'User',
    initials:
      buildInitials(apiSettings?.profile?.name || backendSession?.user?.name || baseUser.name) ||
      backendSession?.user?.initials ||
      baseUser.initials,
    ...(activeRole === PORTAL_ROLES.CLIENT && backendSession?.token
      ? (() => {
        const ownClient = sharedClients.find((client) =>
          client.email && backendSession.user?.email && client.email.toLowerCase() === backendSession.user.email.toLowerCase(),
        );
        return { clientId: ownClient?.id || '', companyName: ownClient?.companyName || '' };
      })()
      : {}),
  };

  const [organizationSettings, setOrganizationSettings] = useState(
    INITIAL_ORGANIZATION_SETTINGS,
  );
  const [notificationPrefsByRole, setNotificationPrefsByRole] = useState({
    [PORTAL_ROLES.SUPER_ADMIN]: INITIAL_NOTIFICATION_PREFERENCES,
    [PORTAL_ROLES.ADMIN]: INITIAL_NOTIFICATION_PREFERENCES,
    [PORTAL_ROLES.TEAM_LEAD]: INITIAL_NOTIFICATION_PREFERENCES,
    [PORTAL_ROLES.EMPLOYEE]: INITIAL_NOTIFICATION_PREFERENCES,
    [PORTAL_ROLES.CLIENT]: INITIAL_NOTIFICATION_PREFERENCES,
  });
  const [settingsInitialSection, setSettingsInitialSection] = useState(
    () => initialPortal.settingsSection || 'profile',
  );
  const [settingsNavNonce, setSettingsNavNonce] = useState(0);
  const [notificationsByRole, setNotificationsByRole] = useState({
    [PORTAL_ROLES.SUPER_ADMIN]: [],
    [PORTAL_ROLES.ADMIN]: [],
    [PORTAL_ROLES.TEAM_LEAD]: [],
    [PORTAL_ROLES.EMPLOYEE]: [],
    [PORTAL_ROLES.CLIENT]: [],
  });
  const notifications = apiNotifications || notificationsByRole[activeRole] || [];
  const notificationPrefs =
    apiSettings?.notificationPreferences || notificationPrefsByRole[activeRole] || INITIAL_NOTIFICATION_PREFERENCES;

  useEffect(() => {
    const token = backendSession?.token;
    if (!token) { setApiSettings(null); setApiNotifications(null); setSettingsApiError(''); return; }
    let cancelled = false;
    const load = async () => {
      setSettingsApiLoading(true);
      try {
        const [settings, page, unread] = await Promise.all([fetchMySettings(token), fetchNotifications(token), fetchUnreadNotificationCount(token)]);
        if (cancelled) return;
        setApiSettings(settings);
        setApiNotifications(page.notifications.map(mapNotification));
        setNotificationUnreadCount(unread);
        setSettingsApiError('');
      } catch (error) {
        if (!cancelled) { setSettingsApiError(error.message); setApiNotifications([]); }
      } finally { if (!cancelled) setSettingsApiLoading(false); }
    };
    load();
    const timer = window.setInterval(load, 30000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [backendSession?.token]);
  const [logoutNotice, setLogoutNotice] = useState(false);
  const [openTaskCreateSignal, setOpenTaskCreateSignal] = useState(false);
  const [openTaskIdSignal, setOpenTaskIdSignal] = useState(null);
  const [openReviewTaskIdSignal, setOpenReviewTaskIdSignal] = useState(null);
  const [openMeetingIdSignal, setOpenMeetingIdSignal] = useState(null);
  const [openInvoiceIdSignal, setOpenInvoiceIdSignal] = useState(null);
  const [attendanceRecordIdSignal, setAttendanceRecordIdSignal] = useState(null);
  const [leaveRequestIdSignal, setLeaveRequestIdSignal] = useState(null);
  const [clientInitialTab, setClientInitialTab] = useState('all');
  const [employeeAttendanceTab, setEmployeeAttendanceTab] = useState(
    () => initialPortal.attendanceInitialTab || 'today',
  );
  const [attendanceModuleTab, setAttendanceModuleTab] = useState('daily');

  useEffect(() => {
    const token = backendSession?.token;
    if (!token) { setIsSessionRestoring(false); return undefined; }
    let cancelled = false;
    setIsSessionRestoring(true);
    setSessionRestoreError('');
    fetchCurrentUser(token).then((user) => {
      if (cancelled) return;
      const restored = { token, role: user.role, mustChangePassword: Boolean(user.mustChangePassword), user: { ...user, name: user.fullName } };
      setBackendSession(restored);
      window.localStorage.setItem('biztask_session', JSON.stringify(restored));
      if (restored.mustChangePassword) {
        setPendingPasswordSession(restored);
        setViewType('login');
        if (window.location.pathname !== '/login') window.history.replaceState({}, '', '/login');
      } else {
        setPendingPasswordSession(null);
        const resolved = resolveAuthenticatedPortalRoute(window.location.pathname, user.role);
        setActiveRole(resolved.role);
        setActiveItemId(resolved.itemId);
        setViewType('portal');
        setRouteGuardNotice(resolved.unauthorizedRoute);
        if (window.location.pathname !== resolved.redirectPath) window.history.replaceState({ activeItemId: resolved.itemId, role: resolved.role }, '', resolved.redirectPath);
      }
    }).catch((error) => {
      if (cancelled) return;
      if (error.status === 401 || error.status === 403) {
        window.localStorage.removeItem('biztask_session');
        setBackendSession(null);
        setPendingPasswordSession(null);
        setViewType('login');
        window.history.replaceState({}, '', '/login');
      } else {
        setSessionRestoreError(error.message || 'Could not verify your session.');
      }
    }).finally(() => { if (!cancelled) setIsSessionRestoring(false); });
    return () => { cancelled = true; };
  }, [backendSession?.token, sessionRestoreAttempt]);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      initialPortal.initialRole === PORTAL_ROLES.EMPLOYEE &&
      initialPortal.attendanceInitialTab &&
      window.location.pathname !== '/employee/attendance'
    ) {
      window.history.replaceState(
        { activeItemId: 'attendance', role: PORTAL_ROLES.EMPLOYEE },
        '',
        '/employee/attendance',
      );
    }
  }, [initialPortal]);
  useEffect(() => {
    if (!backendSession?.token && initialPortal.viewType === 'login' && window.location.pathname !== '/login') {
      window.history.replaceState({}, '', '/login');
    }
  }, [backendSession?.token, initialPortal]);
  const [sharedTasks, setSharedTasks] = useState([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksLoadError, setTasksLoadError] = useState('');

  useEffect(() => {
    const token = backendSession?.token;
    if (!token) return;

    let cancelled = false;
    setTasksLoading(true);
    setTasksLoadError('');

    fetchTasks(token)
      .then((rows) => {
        if (cancelled) return;
        setSharedTasks(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        setTasksLoadError(err.message || 'Failed to load tasks.');
      })
      .finally(() => {
        if (!cancelled) setTasksLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedEmployees, setSharedEmployees] = useState([]);
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [employeesLoadError, setEmployeesLoadError] = useState('');
  useEffect(() => {
    const token = backendSession?.token;
    const canFetchEmployees =
      token &&
      [PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.TEAM_LEAD].includes(activeRole);

    if (!canFetchEmployees) {
      return;
    }

    let cancelled = false;
    setEmployeesLoading(true);
    setEmployeesLoadError('');

    fetchEmployees(token)
      .then((rows) => {
        if (cancelled) return;
        setSharedEmployees(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        setEmployeesLoadError(err.message || 'Failed to load employees.');
      })
      .finally(() => {
        if (!cancelled) setEmployeesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [backendSession?.token, activeRole, syncGeneration]);

  const [sharedTeams, setSharedTeams] = useState([]);
  useEffect(() => {
    const token = backendSession?.token;
    if (!token || ![PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.TEAM_LEAD, PORTAL_ROLES.EMPLOYEE].includes(activeRole)) return;
    let cancelled = false;
    fetchTeams(token)
      .then((teams) => {
        if (!cancelled) setSharedTeams(teams);
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedOnboardingRequests, setSharedOnboardingRequests] = useState([]);
  const [clientRecordsLoadError, setClientRecordsLoadError] = useState('');
  useEffect(() => {
    const token = backendSession?.token;
    if (!token || ![PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.TEAM_LEAD, PORTAL_ROLES.CLIENT].includes(activeRole)) return;
    let cancelled = false;
    setClientRecordsLoadError('');
    fetchClientRecords(token).then(({ records }) => {
      if (cancelled) return;
      const clientRecords = records.filter((record) => record.type === 'client');
      const activeClients = clientRecords.filter((record) => !record.deleted).map((record) => record.payload);
      if (activeRole === PORTAL_ROLES.CLIENT) {
        const ownClient = activeClients[0];
        if (!ownClient) {
          setSharedClients([]);
          setUsersByRole((prev) => ({ ...prev, [PORTAL_ROLES.CLIENT]: { ...prev[PORTAL_ROLES.CLIENT], clientId: '', companyName: '' } }));
          return;
        }
        setSharedClients([ownClient]);
        setUsersByRole((prev) => ({ ...prev, [PORTAL_ROLES.CLIENT]: { ...prev[PORTAL_ROLES.CLIENT], clientId: ownClient.id, companyName: ownClient.companyName || '' } }));
        return;
      }
      setSharedClients(activeClients);
      if ([PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN].includes(activeRole)) {
        const onboardingRecords = records
          .filter((record) => record.type === 'onboarding' && !record.deleted)
          .map((record) => record.payload);
        setSharedOnboardingRequests(onboardingRecords);
      }
    }).catch((error) => {
      if (!cancelled) setClientRecordsLoadError(error.message || 'Failed to load clients.');
    });
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedProjects, setSharedProjects] = useState([]);
  const [projectsLoadError, setProjectsLoadError] = useState('');
  useEffect(() => {
    const token = backendSession?.token;
    if (!token) return;
    let cancelled = false;
    setProjectsLoadError('');
    fetchProjects(token)
      .then((projects) => {
        if (!cancelled) setSharedProjects(projects);
      })
      .catch((error) => {
        if (!cancelled) setProjectsLoadError(error.message || 'Failed to load projects from Neon.');
      });
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedLeads, setSharedLeads] = useState([]);
  const [leadsLoadError, setLeadsLoadError] = useState('');
  useEffect(() => {
    const token = backendSession?.token;
    if (!token || ![PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN].includes(activeRole)) return;
    let cancelled = false;
    setLeadsLoadError('');
    fetchLeads(token).then(({ leads: persistedLeads }) => {
      if (!cancelled) setSharedLeads(persistedLeads);
    }).catch((error) => {
      if (!cancelled) setLeadsLoadError(error.message || 'Failed to load leads from Neon.');
    });
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedMeetings, setSharedMeetings] = useState([]);
  const [meetingsLoadError, setMeetingsLoadError] = useState('');
  useEffect(() => {
    const token = backendSession?.token;
    if (!token) return;
    let cancelled = false;
    setMeetingsLoadError('');
    fetchMeetings(token).then((persistedMeetings) => {
      if (!cancelled) setSharedMeetings(persistedMeetings);
    }).catch((error) => {
      if (!cancelled) setMeetingsLoadError(error.message || 'Failed to load meetings from Neon.');
    });
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedContentItems, setSharedContentItems] = useState([]);
  const [contentLoadError, setContentLoadError] = useState('');
  useEffect(() => {
    const token = backendSession?.token;
    if (!token) return;
    let cancelled = false;
    setContentLoadError('');
    fetchContentItems(token).then(({ items: persistedItems, deletedIds = [] }) => {
      if (cancelled) return;
      const deleted = new Set(deletedIds);
      setSharedContentItems(persistedItems.filter((item) => !deleted.has(item.id)));
    }).catch((error) => {
      if (!cancelled) setContentLoadError(error.message || 'Failed to load content from Neon.');
    });
    return () => { cancelled = true; };
  }, [backendSession?.token, syncGeneration]);
  const [sharedAttendanceRecords, setSharedAttendanceRecords] = useState({});
  const [serverToday, setServerToday] = useState(null);
  const [checkoutPromptNotice, setCheckoutPromptNotice] = useState('');
  const [sharedLeaveRequests, setSharedLeaveRequests] = useState([]);
  const [attendanceLoadError, setAttendanceLoadError] = useState('');

  useEffect(() => {
    const token = backendSession?.token;
    if (!token) return;

    let cancelled = false;
    setAttendanceLoadError('');
    const isEmployee = activeRole === PORTAL_ROLES.EMPLOYEE;
    const loader = isEmployee
      ? fetchMyAttendance(token)
      : ['super_admin', 'admin', 'team_lead'].includes(activeRole)
        ? fetchAuthorizedAttendance(token)
        : null;

    if (!loader) return;

    loader
      .then((res) => {
        if (cancelled) return;
        if (res.serverDate) setServerToday(res.serverDate);
        if (Array.isArray(res.records)) {
          const map = {};
          res.records.forEach((rec) => {
            const key = `${rec.employeeId}_${rec.date}`;
            map[key] = { ...rec, key };
          });
          setSharedAttendanceRecords(map);
        }
        if (Array.isArray(res.leaveRequests)) {
          setSharedLeaveRequests(res.leaveRequests);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Failed to load attendance and leave requests:', err.message);
          setAttendanceLoadError(err.message || 'Failed to load attendance and leave requests.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedInvoices, setSharedInvoices] = useState([]);
  useEffect(() => {
    const token = backendSession?.token;
    if (!token || ![PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.CLIENT].includes(activeRole)) return undefined;
    let cancelled = false;
    fetchInvoices(token).then((invoices) => {
      if (!cancelled) setSharedInvoices(invoices);
    }).catch((error) => {
      console.error('Failed to load invoices from Neon:', error.message);
    });
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedClientMetrics, setSharedClientMetrics] = useState([]);
  useEffect(() => {
    const token = backendSession?.token;
    if (!token || ![PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.TEAM_LEAD, PORTAL_ROLES.CLIENT].includes(activeRole)) {
      return undefined;
    }
    let cancelled = false;
    fetchClientGrowthMetrics(token)
      .then((metrics) => {
        if (!cancelled) setSharedClientMetrics(metrics);
      })
      .catch((err) => {
        console.error('Failed to load client growth metrics:', err.message);
      });
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedActivityLogs, setSharedActivityLogs] = useState([]);
  const [activityLogsLoading, setActivityLogsLoading] = useState(false);
  const [activityLogsError, setActivityLogsError] = useState('');
  useEffect(() => {
    const token = backendSession?.token;
    if (!token || ![PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN].includes(activeRole)) {
      setSharedActivityLogs([]);
      return undefined;
    }
    let cancelled = false;
    setActivityLogsLoading(true);
    fetchActivityLogs(token)
      .then((logs) => {
        if (cancelled) return;
        setSharedActivityLogs(logs);
        setActivityLogsError('');
      })
      .catch((error) => {
        if (!cancelled) setActivityLogsError(error.message || 'Unable to load Activity Logs.');
      })
      .finally(() => { if (!cancelled) setActivityLogsLoading(false); });
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedDailyReportReviews, setSharedDailyReportReviews] = useState({});
  const [sharedEmployeeDailyReports, setSharedEmployeeDailyReports] = useState({});
  useEffect(() => {
    const token = backendSession?.token;
    if (!token || ![PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.TEAM_LEAD].includes(activeRole)) return undefined;
    let cancelled = false;
    fetchAllDailyReports(token)
      .then((reports) => {
        if (cancelled) return;
        const nextMap = {};
        reports.forEach((rep) => {
          nextMap[`${rep.employeeId}_${rep.reportDate}`] = {
            ...rep,
            submissionTime: rep.submittedAt ? rep.submittedAt.slice(11, 16) : '18:00',
            reportStatus: rep.status || 'Submitted',
          };
        });
        setSharedEmployeeDailyReports(nextMap);
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedWorkRequests, setSharedWorkRequests] = useState([]);

  // Central Socket.IO real-time synchronization
  useEffect(() => {
    const token = backendSession?.token;
    if (!token || backendSession?.mustChangePassword) {
      disconnectSocket();
      return undefined;
    }

    const unsubStatus = onSocketStatusChange(setSocketStatus);
    connectSocket(token, {
      onReconnect: () => setSyncGeneration((g) => g + 1),
    });

    const unsubEvents = subscribeDomainEvents((evt) => {
      const type = evt?.eventType || '';
      if (!type) return;

      if (type === 'notification:created' && evt.summary?.notification) {
        const mapped = mapNotification(evt.summary.notification);
        setApiNotifications((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          if (list.some((item) => item.id === mapped.id)) return list;
          return [mapped, ...list];
        });
        setNotificationUnreadCount((c) => c + 1);
        return;
      }

      if (type === 'activity:created') {
        setSyncGeneration((g) => g + 1);
        return;
      }

      if (type.startsWith('task:')) {
        fetchTasks(token).then(setSharedTasks).catch(() => { });
      } else if (type.startsWith('employee:')) {
        if ([PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.TEAM_LEAD].includes(activeRole)) {
          fetchEmployees(token).then(setSharedEmployees).catch(() => { });
        }
        fetchTeams(token).then(setSharedTeams).catch(() => { });
      } else if (type.startsWith('team:')) {
        fetchTeams(token).then(setSharedTeams).catch(() => { });
        if ([PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.TEAM_LEAD].includes(activeRole)) {
          fetchEmployees(token).then(setSharedEmployees).catch(() => { });
        }
      } else if (type.startsWith('attendance:') || type.startsWith('leave:') || type.startsWith('report:')) {
        const loader =
          activeRole === PORTAL_ROLES.EMPLOYEE
            ? fetchMyAttendance(token)
            : ['super_admin', 'admin', 'team_lead'].includes(activeRole)
              ? fetchAuthorizedAttendance(token)
              : null;
        if (loader) {
          loader
            .then((res) => {
              if (Array.isArray(res.records)) {
                const map = {};
                res.records.forEach((rec) => {
                  const key = `${rec.employeeId}_${rec.date}`;
                  map[key] = { ...rec, key };
                });
                setSharedAttendanceRecords(map);
              }
              if (Array.isArray(res.leaveRequests)) {
                setSharedLeaveRequests(res.leaveRequests);
              }
            })
            .catch(() => { });
        }
        if (type.startsWith('report:') && [PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.TEAM_LEAD].includes(activeRole)) {
          fetchAllDailyReports(token)
            .then((reports) => {
              const nextMap = {};
              reports.forEach((rep) => {
                nextMap[`${rep.employeeId}_${rep.reportDate}`] = {
                  ...rep,
                  submissionTime: rep.submittedAt ? rep.submittedAt.slice(11, 16) : '18:00',
                  reportStatus: rep.status || 'Submitted',
                };
              });
              setSharedEmployeeDailyReports(nextMap);
            })
            .catch(() => { });
        }
      } else if (type.startsWith('meeting:')) {
        fetchMeetings(token).then(setSharedMeetings).catch(() => { });
      } else if (type.startsWith('project:')) {
        fetchProjects(token).then(setSharedProjects).catch(() => { });
      } else if (type.startsWith('calendar:') || type.startsWith('content:')) {
        fetchContentItems(token)
          .then(({ items, deletedIds = [] }) => {
            const del = new Set(deletedIds);
            setSharedContentItems(items.filter((i) => !del.has(i.id)));
          })
          .catch(() => { });
      } else if (type.startsWith('work_request:')) {
        if (activeRole === PORTAL_ROLES.CLIENT) {
          fetchClientWorkRequests(token).then(setSharedWorkRequests).catch(() => { });
        } else if ([PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN].includes(activeRole)) {
          fetchAdminClientWorkRequests(token).then(setSharedWorkRequests).catch(() => { });
        } else if ([PORTAL_ROLES.TEAM_LEAD, PORTAL_ROLES.EMPLOYEE].includes(activeRole)) {
          fetchScopedClientWorkRequests(token).then(setSharedWorkRequests).catch(() => { });
        }
      } else if (type.startsWith('invoice:')) {
        if ([PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.CLIENT].includes(activeRole)) {
          fetchInvoices(token).then(setSharedInvoices).catch(() => { });
        }
      } else if (type.startsWith('client:')) {
        if ([PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN, PORTAL_ROLES.CLIENT].includes(activeRole)) {
          fetchClientRecords(token)
            .then(({ records }) => {
              const clients = records.filter((r) => r.type === 'client' && !r.deleted).map((r) => r.payload);
              setSharedClients(activeRole === PORTAL_ROLES.CLIENT ? clients.slice(0, 1) : clients);
            })
            .catch(() => { });
        }
      } else if (type.startsWith('lead:')) {
        if ([PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN].includes(activeRole)) {
          fetchLeads(token).then(({ leads }) => setSharedLeads(leads)).catch(() => { });
        }
      }
    });

    return () => {
      unsubEvents();
      unsubStatus();
    };
  }, [backendSession?.token, backendSession?.mustChangePassword, activeRole]);
  useEffect(() => {
    const token = backendSession?.token;
    if (!token) return undefined;
    const isClient = activeRole === PORTAL_ROLES.CLIENT;
    const isAdmin = [PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN].includes(activeRole);
    const isScopedStaff = [PORTAL_ROLES.TEAM_LEAD, PORTAL_ROLES.EMPLOYEE].includes(activeRole);
    if (!isClient && !isAdmin && !isScopedStaff) return undefined;
    let cancelled = false;
    const loader = isClient
      ? fetchClientWorkRequests(token)
      : isAdmin
        ? fetchAdminClientWorkRequests(token)
        : fetchScopedClientWorkRequests(token);
    loader
      .then((requests) => {
        if (!cancelled) setSharedWorkRequests(requests);
      })
      .catch((error) => console.error('Failed to load client work requests:', error.message));
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);
  const [sharedUserAccounts, setSharedUserAccounts] = useState([]);

  useEffect(() => {
    const token = backendSession?.token;
    if (!token || ![PORTAL_ROLES.SUPER_ADMIN, PORTAL_ROLES.ADMIN].includes(activeRole)) {
      return undefined;
    }
    let cancelled = false;
    fetchPortalUsers(token)
      .then((accounts) => {
        if (!cancelled) setSharedUserAccounts(accounts);
      })
      .catch((error) => console.error('Failed to load portal user accounts:', error.message));
    return () => { cancelled = true; };
  }, [backendSession?.token, activeRole, syncGeneration]);

  const handleDeleteUserAccount = async (account) => {
    if (!backendSession?.token || !account?.id) return;
    await deletePortalUser(backendSession.token, account.id);
    setSharedUserAccounts((prev) => prev.filter((item) => item.id !== account.id));
    if (account.linkedEmployeeId) {
      setSharedEmployees((prev) => prev.filter((emp) => emp.id !== account.linkedEmployeeId));
    }
  };

  const handleEmployeesSync = (updaterOrNext) => {
    const nextEmployees =
      typeof updaterOrNext === 'function' ? updaterOrNext(sharedEmployees) : updaterOrNext;
    setSharedEmployees(nextEmployees);
  };

  const handleClientsSync = (updaterOrNext) => {
    const nextClients =
      typeof updaterOrNext === 'function' ? updaterOrNext(sharedClients) : updaterOrNext;
    setSharedClients(nextClients);
  };

  const handleCreateUserAccount = async (formData) => {
    if (!getCreatablePortalRoles(activeRole).includes(formData.role)) {
      return { type: 'error', message: 'Unauthorized: account creation for this role is not permitted.' };
    }
    if (!['Employee', 'Team Lead'].includes(formData.role)) {
      return { type: 'error', message: `Account creation is not available for ${formData.role}. No account was created.` };
    }
    if (!backendSession?.token) {
      return { type: 'error', message: 'Please sign in to create an account.' };
    }

    const team = sharedTeams.find((item) => item.id === formData.teamId);
    if (formData.role === 'Team Lead' && !team) {
      return { type: 'error', message: 'Select a team for this Team Lead account.' };
    }

    let created;
    try {
      created = await createEmployeeApi(backendSession.token, {
        ...formData,
        teamName: team?.name || '',
        reportingManagerId: '',
        reportingManagerName: 'Leadership',
        joiningDate: getTodayDateStr(),
      });
    } catch (error) {
      return { type: 'error', message: error.message || 'Unable to create account.' };
    }

    const portalMeta = getPortalRedirectMetadata(formData.role);
    const account = {
      id: created.userId,
      fullName: created.fullName,
      initials: created.initials || buildInitials(created.fullName),
      avatarUrl: created.avatarUrl || null,
      email: created.email,
      contactNumber: created.contactNumber,
      role: formData.role,
      accountStatus: 'Invitation Pending',
      mustChangePassword: true,
      isInitialSuperAdmin: false,
      isProtected: false,
      department: created.department || formData.department,
      teamId: created.teamId || '',
      teamName: created.teamName || '',
      designation: created.designation || formData.designation || formData.role,
      linkedEmployeeId: created.id,
      linkedClientId: null,
      clientCompanyName: '',
      portalLabel: portalMeta.portalLabel,
      portalRedirectPath: portalMeta.redirectPath,
      invitationState: created.emailDelivery?.sent
        ? 'Invitation emailed; awaiting password setup'
        : `Account created; email failed: ${created.emailDelivery?.error || 'delivery status unavailable'}`,
      lastInviteSentAt: created.emailDelivery?.sent ? new Date().toISOString() : null,
      lastPasswordResetAt: null,
      createdAt: created.joiningDate || getTodayDateStr(),
    };
    setSharedEmployees((prev) => [created, ...prev.filter((employee) => employee.id !== created.id)]);
    setSharedUserAccounts((prev) => [account, ...prev]);
    appendDemoActivity({
      module: 'Settings & Authorization',
      moduleRouteId: 'settings',
      activityType: 'Account & Role',
      actionDescription: `Created ${formData.role} account ${created.id} for ${created.fullName}.`,
      relatedEntityId: created.id,
      outcome: created.emailDelivery?.sent ? 'Success' : 'Warning',
      updatedValues: { role: formData.role, emailSent: Boolean(created.emailDelivery?.sent) },
    });
    return {
      created: true,
      type: created.emailDelivery?.sent ? 'success' : 'error',
      message: created.emailDelivery?.sent
        ? `${created.fullName} was created and the welcome email was sent.`
        : `${created.fullName} was created, but the welcome email could not be sent. Please check email settings or try again.`,
    };
  };

  const handleUserAccountAction = async ({ type, account }) => {
    if (!account || isProtectedPortalAccount(account)) {
      return { type: 'error', message: 'Protected administrator accounts cannot be modified from this panel.' };
    }
    if (type === 'resend-invite') {
      if (!backendSession?.token || !account.linkedEmployeeId) {
        return { type: 'error', message: 'This account has no linked employee record. No invitation was sent.' };
      }
      try {
        const delivery = await resendEmployeeInviteApi(backendSession.token, account.linkedEmployeeId);
        setSharedUserAccounts((prev) => prev.map((item) => item.id === account.id
          ? { ...item, lastInviteSentAt: new Date().toISOString(), invitationState: 'Invitation emailed; awaiting password setup' }
          : item));
        return { type: 'success', message: 'Invitation email sent successfully.' };
      } catch (error) {
        return { type: 'error', message: error.message || 'Invitation email could not be sent.' };
      }
    }
    return handleUserAccountActionMock({ type, account });
  };

  const handleUserAccountActionMock = ({ type, account }) => {
    if (!account || isProtectedPortalAccount(account)) {
      return {
        type: 'error',
        message:
          'Protected Super Admin and Admin accounts cannot be modified, deactivated, or reset from this panel.',
      };
    }

    if (type === 'reset-password') {
      setSharedUserAccounts((prev) =>
        prev.map((acc) =>
          acc.id === account.id
            ? {
              ...acc,
              accountStatus: 'Password Change Required',
              mustChangePassword: true,
              lastPasswordResetAt: 'Just now (Dec 18, 2026)',
              invitationState:
                'Password reset sent (password change required on next sign-in)',
            }
            : acc,
        ),
      );
      appendDemoActivity({
        module: 'Settings & Authorization',
        moduleRouteId: 'settings',
        activityType: 'Security & Access',
        actionDescription: `Initiated password reset for ${account.fullName} (${account.id}); password change required on next sign-in.`,
        relatedEntityId: account.id,
        outcome: 'Warning',
        updatedValues: { accountStatus: 'Password Change Required' },
      });
      return `Password reset workflow queued for ${account.email}. Status set to "Password Change Required".`;
    }

    if (type === 'toggle-status') {
      const nextIsInactive = account.accountStatus !== 'Inactive';
      const nextAccountStatus = nextIsInactive
        ? 'Inactive'
        : account.mustChangePassword
          ? 'Password Change Required'
          : 'Active';
      const nextEntityStatus = nextIsInactive ? 'Inactive' : 'Active';

      setSharedUserAccounts((prev) =>
        prev.map((acc) =>
          acc.id === account.id ? { ...acc, accountStatus: nextAccountStatus } : acc,
        ),
      );

      if (account.linkedEmployeeId) {
        setSharedEmployees((prev) =>
          prev.map((emp) =>
            emp.id === account.linkedEmployeeId ? { ...emp, status: nextEntityStatus } : emp,
          ),
        );
      }
      if (account.linkedClientId) {
        setSharedClients((prev) =>
          prev.map((cli) =>
            cli.id === account.linkedClientId ? { ...cli, status: nextEntityStatus } : cli,
          ),
        );
      }

      appendDemoActivity({
        module: 'Settings & Authorization',
        moduleRouteId: 'settings',
        activityType: 'Account & Role',
        actionDescription: `Changed account status for ${account.fullName} (${account.id}) to ${nextAccountStatus}.`,
        relatedEntityId: account.id,
        outcome: nextIsInactive ? 'Warning' : 'Updated',
        previousValues: { accountStatus: account.accountStatus },
        updatedValues: { accountStatus: nextAccountStatus },
      });
      return `Account ${account.id} updated to ${nextAccountStatus} across linked directories.`;
    }

    return null;
  };

  const appendDemoActivity = () => { };

  const handleEmitReviewNotifications = (events = []) => {
    if (!Array.isArray(events) || events.length === 0) return;
    setNotificationsByRole((prev) => {
      const next = { ...prev };
      const mapped = events.map((ev, idx) => ({
        id: `notif-rev-${Date.now()}-${idx}`,
        category: ev.category || 'Task Review',
        title: ev.title,
        detail: ev.detail,
        time: 'Just now',
        date: getTodayDateStr(),
        unread: true,
        moduleRouteId: ev.moduleRouteId || 'reviews-reports',
        relatedRecordId: ev.relatedRecordId,
        iconName: ev.iconName || 'reviews-reports',
        targetRole: ev.targetRole,
        recipientName: ev.recipientName,
      }));
      // Queue targeted notifications for Employee/Client portals + notify Super Admin/Admin oversight feeds
      events.forEach((ev, idx) => {
        const portalKey = ev.targetRole;
        if (portalKey) {
          next[portalKey] = [mapped[idx], ...(next[portalKey] || [])];
        }
      });
      const adminAlerts = mapped.map((m) => ({
        ...m,
        moduleRouteId: 'reviews-reports',
      }));
      next[PORTAL_ROLES.SUPER_ADMIN] = [...adminAlerts, ...(next[PORTAL_ROLES.SUPER_ADMIN] || [])];
      next[PORTAL_ROLES.ADMIN] = [...adminAlerts, ...(next[PORTAL_ROLES.ADMIN] || [])];
      return next;
    });
  };

  // Sync browser back/forward navigation without adding external routing libraries
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parsePortalPathname(window.location.pathname, activeRole);
      if (backendSession?.token) {
        const resolved = resolveAuthenticatedPortalRoute(window.location.pathname, activeRole);
        setViewType('portal');
        setActiveRole(resolved.role);
        setActiveItemId(resolved.itemId);
        setRouteGuardNotice(resolved.unauthorizedRoute);
        if (window.location.pathname !== resolved.redirectPath) window.history.replaceState({ activeItemId: resolved.itemId, role: resolved.role }, '', resolved.redirectPath);
        return;
      }
      if (
        parsed.viewType === 'landing' ||
        parsed.viewType === 'login' ||
        parsed.viewType === 'not-found'
      ) {
        setViewType(parsed.viewType);
        setRouteGuardNotice(false);
        return;
      }
      if (parsed.routePortalRole) {
        setViewType('login');
        window.history.replaceState({}, '', '/login');
        return;
      }
      setViewType('login');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeRole, backendSession?.token]);

  const navigateTo = (targetId, options = {}) => {
    const nextRole = activeRole;
    const nextNavItems = getPortalNavigation(nextRole).items;
    let resolvedTargetId = targetId;
    if (nextRole === PORTAL_ROLES.EMPLOYEE) {
      if (targetId === 'attendance-history') {
        resolvedTargetId = 'attendance';
        setEmployeeAttendanceTab('history');
      } else if (targetId === 'leave-wfh') {
        resolvedTargetId = 'attendance';
        setEmployeeAttendanceTab('leave-wfh');
      } else if (targetId === 'attendance') {
        setEmployeeAttendanceTab(options.attendanceTab || 'today');
      }
    }
    setActiveItemId(resolvedTargetId);
    setCheckoutPromptNotice(
      resolvedTargetId === 'daily-reports' && options.checkoutPrompt
        ? 'Please submit your Daily Work Report before checking out.'
        : '',
    );
    setRouteGuardNotice(false);
    setOpenTaskCreateSignal(Boolean(resolvedTargetId === 'tasks' && options.openCreate));
    setOpenTaskIdSignal(
      ['tasks', 'my-tasks'].includes(resolvedTargetId) && options.openTaskId ? options.openTaskId : null,
    );
    setOpenReviewTaskIdSignal(
      ['reviews-reports', 'task-submissions'].includes(resolvedTargetId) && options.openReviewTaskId
        ? options.openReviewTaskId
        : null,
    );
    setOpenMeetingIdSignal(
      resolvedTargetId === 'meetings' && options.openMeetingId ? options.openMeetingId : null,
    );
    setOpenInvoiceIdSignal(
      resolvedTargetId === 'invoices-finance' && options.openInvoiceId ? options.openInvoiceId : null,
    );
    setAttendanceRecordIdSignal(
      resolvedTargetId === 'attendance' ? options.attendanceRecordId || null : null,
    );
    setLeaveRequestIdSignal(
      resolvedTargetId === 'attendance' ? options.leaveRequestId || null : null,
    );
    setClientInitialTab(
      resolvedTargetId === 'clients' && options.initialTab ? options.initialTab : 'all',
    );
    if (resolvedTargetId === 'attendance') {
      setAttendanceModuleTab(['daily', 'monthly', 'requests'].includes(options.attendanceTab)
        ? options.attendanceTab
        : 'daily');
    }
    if (resolvedTargetId === 'settings') {
      setSettingsInitialSection(options.section || 'profile');
      setSettingsNavNonce((n) => n + 1);
    } else if (resolvedTargetId === PROFILE_VIEW_ID) {
      setSettingsInitialSection('profile');
      setSettingsNavNonce((n) => n + 1);
    }
    const targetPath = buildPortalPath(nextRole, resolvedTargetId, nextNavItems);

    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({ activeItemId: resolvedTargetId, role: nextRole }, '', targetPath);
    }
  };

  const isProfileView = activeItemId === PROFILE_VIEW_ID;
  const isSettingsView = activeItemId === 'settings';
  const activeItem = navItems.find((item) => item.id === activeItemId) || navItems[0];
  const dynamicTitle = isProfileView
    ? 'My Profile'
    : isSettingsView
      ? 'Settings & Notifications'
      : activeItem.label;

  useEffect(() => {
    if (viewType === 'landing') {
      document.title = 'BizTask — Where People, Projects and Progress Come Together';
      return;
    }
    if (viewType === 'login') {
      document.title = 'Sign in — BizTask';
      return;
    }
    if (viewType === 'not-found') {
      document.title = 'Page Not Found — BizTask';
      return;
    }
    const prefix =
      activeRole === PORTAL_ROLES.ADMIN
        ? 'Admin · '
        : activeRole === PORTAL_ROLES.TEAM_LEAD
          ? 'Team Lead · '
          : activeRole === PORTAL_ROLES.EMPLOYEE
            ? 'Employee · '
            : activeRole === PORTAL_ROLES.CLIENT
              ? 'Client · '
              : '';
    document.title = `${dynamicTitle} — ${prefix}BizTask`;
  }, [viewType, dynamicTitle, activeRole]);

  const navigatePublic = (targetPath) => {
    const nextView = targetPath === '/login' ? 'login' : 'landing';
    setViewType(nextView);
    setLogoutNotice(false);
    setRouteGuardNotice(false);
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({ viewType: nextView }, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };
  const handleBackendLogin = async ({ email, password, role }) => {
    setSessionRestoreError('');
    const session = await loginUser({ email, password, role });
    const verifiedRole = session.user.role;
    const normalizedSession = {
      token: session.token,
      role: verifiedRole,
      mustChangePassword: session.mustChangePassword,
      user: {
        ...session.user,
        name: session.user.fullName,
        role: verifiedRole,
      },
    };

    setBackendSession(normalizedSession);
    setPendingPasswordSession(session.mustChangePassword ? normalizedSession : null);
    localStorage.setItem(
      'biztask_session',
      JSON.stringify(normalizedSession)
    );

    if (!session.mustChangePassword) {
      const resolved = resolveAuthenticatedPortalRoute(
        '/',
        verifiedRole
      );

      setActiveRole(resolved.role);
      setActiveItemId(resolved.itemId);
      setRouteGuardNotice(false);
      setViewType('portal');
      window.history.replaceState({ activeItemId: resolved.itemId, role: resolved.role }, '', resolved.redirectPath);
    }

    return normalizedSession;
  };

  const handleBackendFirstLoginPasswordChange = async ({
    currentPassword,
    newPassword,
    session,
  }) => {
    await changeUserPassword({
      currentPassword,
      newPassword,
      session,
    });

    const updatedSession = {
      ...session,
      user: { ...session.user, mustChangePassword: false },
      mustChangePassword: false,
    };

    setBackendSession(updatedSession);
    setPendingPasswordSession(null);
    localStorage.setItem('biztask_session', JSON.stringify(updatedSession));

    const resolved = resolveAuthenticatedPortalRoute(
      '/',
      updatedSession.role
    );

    setActiveRole(resolved.role);
    setActiveItemId(resolved.itemId);
    setRouteGuardNotice(false);
    setViewType('portal');
    window.history.replaceState({ activeItemId: resolved.itemId, role: resolved.role }, '', resolved.redirectPath);

    return updatedSession;
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchingModules = normalizedQuery
    ? navItems.filter(
      (item) =>
        item.label.toLowerCase().includes(normalizedQuery) ||
        item.description.toLowerCase().includes(normalizedQuery),
    )
    : [];

  const handleMarkAllRead = async () => {
    if (backendSession?.token) {
      try {
        await markNotificationsRead(backendSession.token);
        setApiNotifications((items) => (items || []).map((item) => ({ ...item, unread: false })));
        setNotificationUnreadCount(0);
      } catch (error) { setSettingsApiError(error.message); }
      return;
    }
    setNotificationsByRole((prev) => ({
      ...prev,
      [activeRole]: (prev[activeRole] || []).map((n) => ({ ...n, unread: false })),
    }));
  };

  const handleSelectNotification = async (item) => {
    if (!item) return;
    if (backendSession?.token && item.unread) {
      try {
        await updateNotificationRead(backendSession.token, item.id, true);
        setApiNotifications((items) => (items || []).map((n) => n.id === item.id ? { ...n, unread: false } : n));
        setNotificationUnreadCount((count) => Math.max(0, count - 1));
      } catch (error) { setSettingsApiError(error.message); }
    } else if (!backendSession?.token) {
      setNotificationsByRole((prev) => ({
        ...prev,
        [activeRole]: (prev[activeRole] || []).map((n) =>
          n.id === item.id ? { ...n, unread: false } : n,
        ),
      }));
    }

    const type = String(item.type || item.category || item.module || '').toLowerCase();
    const module = String(item.module || '').toLowerCase();
    const options = { ...(item.targetOptions || {}) };
    let routeId = item.moduleRouteId || item.targetRoute || item.targetModuleId;
    if (activeRole === 'employee' && routeId === 'tasks') routeId = 'my-tasks';
    if (activeRole === 'employee' && routeId === 'reviews-reports') routeId = 'task-submissions';
    if (activeRole === 'client' && routeId === 'invoices-finance') routeId = 'invoices';
    if (routeId && !navItems.some((n) => n.id === routeId)) routeId = undefined;
    if (/security|password|account/.test(`${type} ${module}`)) {
      routeId = 'settings';
      options.section = 'security';
    } else if (/leave|wfh/.test(type)) {
      routeId = 'attendance';
      options.attendanceTab = 'requests';
      if (activeRole === 'employee') options.attendanceTab = 'leave-wfh';
    } else if (/attendance/.test(type) && !routeId) {
      routeId = 'attendance';
      options.attendanceTab = activeRole === 'employee' ? 'history' : 'daily';
    } else if (/invoice|payment|finance/.test(`${type} ${module}`) && !routeId) {
      routeId = activeRole === 'client' ? 'invoices' : 'invoices-finance';
    } else if (/meeting/.test(type) && !routeId) {
      routeId = 'meetings';
    } else if (/task/.test(type) && !routeId) {
      routeId = activeRole === 'employee' ? 'my-tasks' : 'tasks';
    }

    if (
      routeId &&
      navItems.some((n) => n.id === routeId) &&
      canNavigateRelatedModule(activeRole, routeId)
    ) {
      const recordId = item.relatedRecordId || item.entityId;
      if ((routeId === 'tasks' || routeId === 'my-tasks') && recordId) {
        options.openTaskId = recordId;
      } else if (['reviews-reports', 'task-submissions'].includes(routeId) && recordId) {
        options.openReviewTaskId = recordId;
      } else if (routeId === 'meetings' && recordId) {
        options.openMeetingId = recordId;
      } else if (routeId === 'invoices-finance' && recordId) {
        options.openInvoiceId = options.invoiceId || item.metadata?.invoiceId || recordId;
      } else if (routeId === 'attendance' && recordId) {
        if (/leave|wfh/.test(type)) options.leaveRequestId = recordId;
        else options.attendanceRecordId = recordId;
      } else if (routeId === 'clients' && recordId && /onboard/.test(type)) {
        options.initialTab = 'onboarding';
      }
      navigateTo(routeId, options);
    }
  };

  const handleViewAllNotifications = () => {
    navigateTo('settings', { section: 'notifications' });
  };

  const saveSettings = async (patch) => {
    if (!backendSession?.token) return null;
    setSettingsApiError('');
    try {
      const saved = await saveMySettings(backendSession.token, patch);
      setApiSettings(saved);
      if (patch?.profile && saved?.profile) {
        const nextName = saved.profile.name || backendSession.user?.name || '';
        const nextInitials = buildInitials(nextName) || backendSession.user?.initials || 'BZ';
        const nextAvatarUrl = saved.profile.avatarUrl ?? null;
        const nextEmail = saved.profile.email || backendSession.user?.email || '';
        const nextPhone = saved.profile.phone ?? backendSession.user?.phone ?? '';

        setBackendSession((prev) => {
          if (!prev) return prev;
          const updated = {
            ...prev,
            user: {
              ...prev.user,
              name: nextName,
              initials: nextInitials,
              email: nextEmail,
              phone: nextPhone,
              avatarUrl: nextAvatarUrl,
            },
          };
          try {
            window.localStorage.setItem('biztask_session', JSON.stringify(updated));
          } catch {
            // ignore storage errors
          }
          return updated;
        });

        handleEmployeesSync((prev) =>
          prev.map((emp) =>
            emp.userId === backendSession.user?.id ||
            (backendSession.user?.linkedEmployeeId && emp.id === backendSession.user.linkedEmployeeId)
              ? {
                  ...emp,
                  fullName: nextName,
                  initials: nextInitials,
                  email: nextEmail,
                  contactNumber: nextPhone,
                  avatarUrl: nextAvatarUrl,
                }
              : emp,
          ),
        );

        setSharedUserAccounts((prev) =>
          prev.map((acc) =>
            acc.id === backendSession.user?.id
              ? {
                  ...acc,
                  fullName: nextName,
                  initials: nextInitials,
                  email: nextEmail,
                  contactNumber: nextPhone,
                  avatarUrl: nextAvatarUrl,
                }
              : acc,
          ),
        );
      }
      return saved;
    } catch (error) { setSettingsApiError(error.message); throw error; }
  };
  const handleDeleteNotification = async (item) => {
    if (!backendSession?.token) return;
    try {
      await deleteNotificationApi(backendSession.token, item.id);
      setApiNotifications((items) => (items || []).filter((n) => n.id !== item.id));
      if (item.unread) setNotificationUnreadCount((count) => Math.max(0, count - 1));
    } catch (error) { setSettingsApiError(error.message); }
  };

  const handleLogout = () => {
    disconnectSocket();
    window.localStorage.removeItem('biztask_session');
    setBackendSession(null);
    setSessionRestoreError('');
    setPendingPasswordSession(null);
    setLogoutNotice(false);
    setRouteGuardNotice(false);
    setViewType('login');
    window.history.replaceState({}, '', '/login');
    if (typeof onSessionLogout === 'function') {
      onSessionLogout();
    }
  };

  if (isSessionRestoring) return <div className="min-h-screen grid place-items-center bg-[#F8F8F6] text-[13px] text-[#52524E]" role="status">Verifying your BizTask session…</div>;
  if (sessionRestoreError) return <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#F8F8F6] p-6 text-center"><p role="alert" className="text-[13px] text-[#8E2A2A]">{sessionRestoreError}</p><div className="flex gap-2"><button type="button" className="rounded-[8px] bg-[#292929] px-4 py-2 text-[12px] font-medium text-white" onClick={() => setSessionRestoreAttempt((attempt) => attempt + 1)}>Retry session check</button><button type="button" className="rounded-[8px] border border-[#E4E1E0] px-4 py-2 text-[12px] font-medium" onClick={handleLogout}>Log out</button></div></div>;

  if (viewType === 'landing') {
    return <LandingPage onLoginClick={() => navigatePublic('/login')} />;
  }

  if (viewType === 'login') {
    return (
      <LoginPage
        onBackHome={pendingPasswordSession ? undefined : () => navigatePublic('/')}
        onBackendLogin={handleBackendLogin}
        onBackendFirstLoginPasswordChange={handleBackendFirstLoginPasswordChange}
        onBackendPasswordSetup={setupAccountPassword}
        initialPendingSession={pendingPasswordSession}
      />
    );
  }

  if (viewType === 'not-found') {
    return (
      <div className="min-h-screen bg-[#F8F8F6] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#E4E1E0] bg-white p-7 text-center shadow-sm">
          <div className="mx-auto mb-4 inline-flex items-center rounded-[10px] bg-black px-3.5 py-2">
            <img
              src="/assets/biztask-logo.png"
              alt="BizTask"
              className="h-8 w-auto object-contain"
            />
          </div>
          <h1 className="text-xl font-bold text-[#292929]">Page Not Found</h1>
          <p className="mt-2 text-[13px] text-[#5F5D59]">
            The requested route does not exist or requires portal authentication.
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigatePublic('/')}
              className="rounded-[8px] border border-[#E4E1E0] bg-white px-4 py-2 text-[13px] font-semibold text-[#292929] hover:bg-[#F8F8F6]"
            >
              Go to Home
            </button>
            <button
              type="button"
              onClick={() => navigatePublic('/login')}
              className="rounded-[8px] bg-[#292929] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1a1a1a]"
            >
              Go to Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout
      role={activeRole}
      user={currentUser}
      activeItemId={isProfileView ? null : activeItem.id}
      pageTitle={dynamicTitle}
      onSelectItem={navigateTo}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      notifications={notifications}
      unreadNotificationCount={backendSession?.token ? notificationUnreadCount : undefined}
      notificationsLoading={settingsApiLoading && Boolean(backendSession?.token)}
      onMarkAllRead={handleMarkAllRead}
      onSelectNotification={handleSelectNotification}
      onDeleteNotification={handleDeleteNotification}
      onViewAllNotifications={handleViewAllNotifications}
      onOpenProfile={() => navigateTo(PROFILE_VIEW_ID)}
      onLogout={handleLogout}
    >
      <ToastNotification
        feedback={onboardingInviteFeedback}
        onDismiss={() => setOnboardingInviteFeedback(null)}
      />
      {backendSession?.token && (socketStatus === 'reconnecting' || socketStatus === 'disconnected' || socketStatus === 'error') && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E7C658] bg-[#F5D66F]/25 px-3.5 py-2 text-[11px] font-medium text-[#292929]"
        >
          <span>
            {socketStatus === 'reconnecting'
              ? 'Reconnecting live sync...'
              : 'Live sync paused — changes will reconcile automatically once reconnected.'}
          </span>
        </div>
      )}
      {routeGuardNotice && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E9C1C1] bg-[#FBE4E4]/65 px-4 py-3"
        >
          <p className="text-[12px] font-medium text-[#8E2A2A]">
            Portal route protection active: that route belongs to a different portal. You have been redirected to your authorized {portalLabel} workspace.
          </p>
          <button
            type="button"
            onClick={() => {
              setRouteGuardNotice(false);
              if (typeof window !== 'undefined') {
                window.history.replaceState({}, '', getPortalHomePath(activeRole));
              }
            }}
            className="h-[32px] rounded-[8px] bg-[#292929] px-3.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
          >
            Return to {portalLabel} Home
          </button>
        </div>
      )}
      {logoutNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E4E1E0] bg-[#E7DDC5]/60 px-4 py-3"
        >
          <p className="text-[12px] font-medium text-[#292929]">
            You have signed out of {currentUser.name} ({currentUser.roleTitle}).
          </p>
          <button
            type="button"
            onClick={() => setLogoutNotice(false)}
            className="h-[32px] rounded-[8px] bg-[#292929] px-3.5 text-[11px] font-medium text-white hover:bg-[#3A3A3A] transition-colors duration-150 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      {activeRole === PORTAL_ROLES.CLIENT ? (
        !isProfileView && !isSettingsView && activeItem.id === 'dashboard' ? (
          <ClientDashboard
            user={currentUser}
            clients={sharedClients}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            workRequests={sharedWorkRequests}
            invoices={sharedInvoices}
            meetings={sharedMeetings}
            apiToken={backendSession?.token || ''}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
            onNavigate={navigateTo}
          />
        ) : !isProfileView && activeItem.id === 'work-requests' ? (
          <ClientWorkRequestsPage
            user={currentUser}
            workRequests={sharedWorkRequests}
            tasks={sharedTasks}
            apiToken={backendSession?.token || ''}
            onWorkRequestsChange={setSharedWorkRequests}
            onLogActivity={appendDemoActivity}
            onNotifyAdmins={(ev) =>
              setNotificationsByRole((prev) => {
                const entry = {
                  id: `wr-notif-${Date.now()}`,
                  time: 'Just now',
                  date: getTodayDateStr(),
                  unread: true,
                  ...ev,
                };
                return {
                  ...prev,
                  [PORTAL_ROLES.SUPER_ADMIN]: [entry, ...(prev[PORTAL_ROLES.SUPER_ADMIN] || [])],
                  [PORTAL_ROLES.ADMIN]: [entry, ...(prev[PORTAL_ROLES.ADMIN] || [])],
                };
              })
            }
          />
        ) : !isProfileView && activeItem.id === 'reviews-notes' ? (
          <ClientReviewsPage
            user={currentUser}
            employees={sharedEmployees}
            tasks={sharedTasks}
            apiToken={backendSession?.token || ''}
            onTasksChange={setSharedTasks}
            onLogActivity={appendDemoActivity}
            onNotifyTeam={(ev) =>
              setNotificationsByRole((prev) => {
                const entry = {
                  id: `cli-rev-${Date.now()}`,
                  time: 'Just now',
                  date: getTodayDateStr(),
                  unread: true,
                  ...ev,
                };
                return {
                  ...prev,
                  [PORTAL_ROLES.TEAM_LEAD]: [entry, ...(prev[PORTAL_ROLES.TEAM_LEAD] || [])],
                  [PORTAL_ROLES.ADMIN]: [entry, ...(prev[PORTAL_ROLES.ADMIN] || [])],
                  [PORTAL_ROLES.SUPER_ADMIN]: [entry, ...(prev[PORTAL_ROLES.SUPER_ADMIN] || [])],
                };
              })
            }
          />
        ) : !isProfileView && activeItem.id === 'invoices' ? (
          <ClientInvoicesPage user={currentUser} invoices={sharedInvoices} apiToken={backendSession?.token || ''} />
        ) : !isProfileView && activeItem.id === 'content-calendar' ? (
          <ContentCalendarPage
            role={activeRole}
            authenticatedClientId={currentUser.clientId}
            items={sharedContentItems}
            clients={sharedClients}
            projects={sharedProjects}
            projectsLoadError={projectsLoadError}
            clientRecordsLoadError={clientRecordsLoadError}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            currentUser={currentUser}
            onItemsChange={setSharedContentItems}
            authToken={backendSession?.token || ''}
            contentLoadError={contentLoadError}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'growth' ? (
          <ClientGrowthPage user={currentUser} clientMetrics={sharedClientMetrics} apiToken={backendSession?.token || ''} />
        ) : !isProfileView && activeItem.id === 'meetings' ? (
          <MeetingsPage
            role={activeRole}
            meetings={sharedMeetings}
            employees={sharedEmployees}
            teams={sharedTeams}
            clients={sharedClients}
            tasks={sharedTasks}
            currentUser={currentUser}
            onMeetingsChange={setSharedMeetings}
            authToken={backendSession?.token || ''}
            meetingsLoadError={meetingsLoadError}
            onLogActivity={appendDemoActivity}
            openMeetingIdSignal={openMeetingIdSignal}
            onConsumeMeetingIdSignal={() => setOpenMeetingIdSignal(null)}
          />
        ) : isProfileView || isSettingsView ? (
          <SettingsPage
            key={`${activeRole}-${isProfileView ? 'profile-view' : `settings-${settingsInitialSection}-${settingsNavNonce}`}`}
            role={activeRole}
            initialSection={isProfileView ? 'profile' : settingsInitialSection}
            user={currentUser}
            organization={organizationSettings}
            notifications={notifications}
            notificationPreferences={notificationPrefs}
            apiLoading={settingsApiLoading}
            apiError={settingsApiError}
            unreadNotificationCount={backendSession?.token ? notificationUnreadCount : undefined}
            onDeleteNotification={handleDeleteNotification}
            onSaveProfile={(nextFields) => {
              if (backendSession?.token) return saveSettings({ profile: { name: nextFields.name, email: nextFields.email, phone: nextFields.phone, avatarUrl: nextFields.avatarUrl } });
              const mergedUser = { ...currentUser, ...nextFields };
              setUsersByRole((prev) => ({
                ...prev,
                [activeRole]: mergedUser,
              }));
              appendDemoActivity({
                module: 'Settings & Authorization',
                moduleRouteId: 'settings',
                activityType: 'Account & Role',
                actionDescription: `Updated contact details for ${mergedUser.name} (${mergedUser.companyName}).`,
                relatedEntityId: mergedUser.id,
                outcome: 'Success',
              });
            }}
            onToggleNotificationPreference={(prefId, channel) => {
              if (backendSession?.token) { const next = notificationPrefs.map((pref) => pref.id === prefId && !pref.mandatory ? { ...pref, [channel]: !pref[channel] } : pref); return saveSettings({ notificationPreferences: next }); }
              setNotificationPrefsByRole((prev) => ({
                ...prev,
                [activeRole]: (prev[activeRole] || []).map((pref) =>
                  pref.id === prefId && !pref.mandatory && channel
                    ? { ...pref, [channel]: !pref[channel] }
                    : pref,
                ),
              }));
            }}
            onMarkAllRead={handleMarkAllRead}
            onSelectNotification={handleSelectNotification}
            onLogout={handleLogout}
          />
        ) : (
          <ModulePlaceholder
            portalLabel={portalLabel}
            activeItem={activeItem}
            isProfileView={isProfileView}
            portalPath={buildPortalPath(activeRole, activeItemId, navItems)}
            user={currentUser}
            searchQuery={searchQuery}
            matchingModules={matchingModules}
            onSelectItem={navigateTo}
            onClearSearch={() => setSearchQuery('')}
            logoutNotice={false}
            onDismissLogoutNotice={() => setLogoutNotice(false)}
          />
        )
      ) : activeRole === PORTAL_ROLES.EMPLOYEE ? (
        !isProfileView && activeItem.id === 'dashboard' ? (
          <EmployeeDashboard
            user={currentUser}
            authToken={backendSession?.token || ''}
            serverToday={serverToday}
            employees={sharedEmployees}
            tasks={sharedTasks}
            workRequests={sharedWorkRequests}
            meetings={sharedMeetings}
            attendanceRecords={sharedAttendanceRecords}
            onAttendanceRecordsChange={setSharedAttendanceRecords}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
            onNavigate={navigateTo}
          />
        ) : !isProfileView && activeItem.id === 'my-tasks' ? (
          <MyTasksPage
            user={currentUser}
            authToken={backendSession?.token || ''}
            tasks={sharedTasks}
            initialTaskId={openTaskIdSignal}
            onTasksChange={setSharedTasks}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'task-submissions' ? (
          <EmployeeSubmissionsPage
            user={currentUser}
            initialReviewTaskId={openReviewTaskIdSignal}
            authToken={backendSession?.token || ''}
            employees={sharedEmployees}
            tasks={sharedTasks}
            onTasksChange={setSharedTasks}
            onLogActivity={appendDemoActivity}
            onNotifyTeamLead={(ev) =>
              setNotificationsByRole((prev) => ({
                ...prev,
                [PORTAL_ROLES.TEAM_LEAD]: [
                  {
                    id: `tl-sub-${Date.now()}`,
                    time: 'Just now',
                    date: getTodayDateStr(),
                    unread: true,
                    ...ev,
                  },
                  ...(prev[PORTAL_ROLES.TEAM_LEAD] || []),
                ],
              }))
            }
          />
        ) : !isProfileView && activeItem.id === 'attendance' ? (
          <EmployeeAttendancePage
            key={employeeAttendanceTab}
            initialTab={employeeAttendanceTab}
            user={currentUser}
            authToken={backendSession?.token || ''}
            serverToday={serverToday}
            employees={sharedEmployees}
            attendanceRecords={sharedAttendanceRecords}
            leaveRequests={sharedLeaveRequests}
            onAttendanceRecordsChange={setSharedAttendanceRecords}
            onLeaveRequestsChange={setSharedLeaveRequests}
            onNavigate={navigateTo}
            onLogActivity={appendDemoActivity}
            onNotifyApprover={(ev) =>
              setNotificationsByRole((prev) => ({
                ...prev,
                [PORTAL_ROLES.TEAM_LEAD]: [
                  {
                    id: `tl-lw-${Date.now()}`,
                    time: 'Just now',
                    date: getTodayDateStr(),
                    unread: true,
                    ...ev,
                  },
                  ...(prev[PORTAL_ROLES.TEAM_LEAD] || []),
                ],
              }))
            }
          />
        ) : !isProfileView && activeItem.id === 'daily-reports' ? (
          <EmployeeDailyReportPage
            user={currentUser}
            authToken={backendSession?.token || ''}
            serverToday={serverToday}
            checkoutPromptNotice={checkoutPromptNotice}
            employees={sharedEmployees}
            tasks={sharedTasks}
            attendanceRecords={sharedAttendanceRecords}
            onAttendanceRecordsChange={setSharedAttendanceRecords}
            submittedReportsByKey={sharedEmployeeDailyReports}
            onSaveSubmittedReport={(key, report) =>
              setSharedEmployeeDailyReports((prev) => ({ ...prev, [key]: report }))
            }
            onNavigate={navigateTo}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'meetings' ? (
          <MeetingsPage
            role={activeRole}
            meetings={sharedMeetings}
            employees={sharedEmployees}
            teams={sharedTeams}
            clients={sharedClients}
            tasks={sharedTasks}
            currentUser={currentUser}
            onMeetingsChange={setSharedMeetings}
            authToken={backendSession?.token || ''}
            meetingsLoadError={meetingsLoadError}
            onLogActivity={appendDemoActivity}
            openMeetingIdSignal={openMeetingIdSignal}
            onConsumeMeetingIdSignal={() => setOpenMeetingIdSignal(null)}
          />
        ) : !isProfileView && activeItem.id === 'content-calendar' ? (
          <ContentCalendarPage
            role={activeRole}
            items={sharedContentItems}
            clients={sharedClients}
            projects={sharedProjects}
            projectsLoadError={projectsLoadError}
            clientRecordsLoadError={clientRecordsLoadError}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            currentUser={currentUser}
            onItemsChange={setSharedContentItems}
            authToken={backendSession?.token || ''}
            contentLoadError={contentLoadError}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'teams' ? (
          <EmployeeMyTeamPage
            user={currentUser}
            authToken={backendSession?.token || ''}
            teams={sharedTeams}
            employees={sharedEmployees}
          />
        ) : isProfileView || isSettingsView ? (
          <SettingsPage
            key={`${activeRole}-${isProfileView ? 'profile-view' : `settings-${settingsInitialSection}-${settingsNavNonce}`}`}
            role={activeRole}
            initialSection={isProfileView ? 'profile' : settingsInitialSection}
            user={currentUser}
            organization={organizationSettings}
            notifications={notifications}
            notificationPreferences={notificationPrefs}
            apiLoading={settingsApiLoading}
            apiError={settingsApiError}
            unreadNotificationCount={backendSession?.token ? notificationUnreadCount : undefined}
            onDeleteNotification={handleDeleteNotification}
            onSaveProfile={(nextFields) => {
              if (backendSession?.token) return saveSettings({ profile: { name: nextFields.name, email: nextFields.email, phone: nextFields.phone, avatarUrl: nextFields.avatarUrl } });
              const mergedUser = { ...currentUser, ...nextFields };
              setUsersByRole((prev) => ({
                ...prev,
                [activeRole]: mergedUser,
              }));
              if (mergedUser.linkedEmployeeId) {
                handleEmployeesSync((prev) =>
                  prev.map((emp) =>
                    emp.id === mergedUser.linkedEmployeeId
                      ? {
                        ...emp,
                        fullName: mergedUser.name,
                        initials: mergedUser.initials,
                        email: mergedUser.email,
                        contactNumber: mergedUser.phone,
                        avatarUrl: mergedUser.avatarUrl,
                      }
                      : emp,
                  ),
                );
              }
              appendDemoActivity({
                module: 'Settings & Authorization',
                moduleRouteId: 'settings',
                activityType: 'Account & Role',
                actionDescription: `Updated profile information for ${mergedUser.name}.`,
                relatedEntityId: mergedUser.id,
                outcome: 'Success',
              });
            }}
            onToggleNotificationPreference={(prefId, channel) => {
              if (backendSession?.token) { const next = notificationPrefs.map((pref) => pref.id === prefId && !pref.mandatory ? { ...pref, [channel]: !pref[channel] } : pref); return saveSettings({ notificationPreferences: next }); }
              setNotificationPrefsByRole((prev) => ({
                ...prev,
                [activeRole]: (prev[activeRole] || []).map((pref) =>
                  pref.id === prefId && !pref.mandatory && channel
                    ? { ...pref, [channel]: !pref[channel] }
                    : pref,
                ),
              }));
            }}
            onMarkAllRead={handleMarkAllRead}
            onSelectNotification={handleSelectNotification}
            onLogout={handleLogout}
          />
        ) : (
          <ModulePlaceholder
            portalLabel={portalLabel}
            activeItem={activeItem}
            isProfileView={isProfileView}
            portalPath={buildPortalPath(activeRole, activeItemId, navItems)}
            user={currentUser}
            searchQuery={searchQuery}
            matchingModules={matchingModules}
            onSelectItem={navigateTo}
            onClearSearch={() => setSearchQuery('')}
            logoutNotice={false}
            onDismissLogoutNotice={() => setLogoutNotice(false)}
          />
        )
      ) : activeRole === PORTAL_ROLES.TEAM_LEAD ? (
        !isProfileView && activeItem.id === 'dashboard' ? (
          <TeamLeadDashboard
            user={currentUser}
            authToken={backendSession?.token || ''}
            serverToday={serverToday}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            clients={sharedClients}
            workRequests={sharedWorkRequests}
            meetings={sharedMeetings}
            attendanceRecords={sharedAttendanceRecords}
            onAttendanceRecordsChange={setSharedAttendanceRecords}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
            onNavigate={navigateTo}
          />
        ) : !isProfileView && activeItem.id === 'my-tasks' ? (
          <MyTasksPage
            user={currentUser}
            authToken={backendSession?.token || ''}
            tasks={sharedTasks}
            initialTaskId={openTaskIdSignal}
            onTasksChange={setSharedTasks}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'tasks' ? (
          <TeamTasksPage
            user={currentUser}
            authToken={backendSession?.token || ''}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            clients={sharedClients}
            attendanceRecords={sharedAttendanceRecords}
            openTaskIdSignal={openTaskIdSignal}
            onConsumeTaskIdSignal={() => setOpenTaskIdSignal(null)}
            onTasksChange={setSharedTasks}
            onNavigateReviews={() => navigateTo('reviews-reports')}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'teams' ? (
          <MyTeamPage
            role={activeRole}
            user={currentUser}
            authToken={backendSession?.token || ''}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            attendanceRecords={sharedAttendanceRecords}
            onTasksChange={setSharedTasks}
            onOpenTeamTask={(taskId) => navigateTo('tasks', { openTaskId: taskId })}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'reviews-reports' ? (
          <TeamTaskReviewsPage
            user={currentUser}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            clients={sharedClients}
            openReviewTaskIdSignal={openReviewTaskIdSignal}
            onConsumeReviewTaskIdSignal={() => setOpenReviewTaskIdSignal(null)}
            onTasksChange={setSharedTasks}
            onLogActivity={appendDemoActivity}
            onEmitNotifications={handleEmitReviewNotifications}
            apiToken={backendSession?.token || ''}
          />
        ) : !isProfileView && activeItem.id === 'attendance' ? (
          <AttendanceLeavePage
            role={activeRole}
            initialTab={attendanceModuleTab}
            initialRecordId={attendanceRecordIdSignal}
            initialLeaveRequestId={leaveRequestIdSignal}
            employees={sharedEmployees}
            teams={sharedTeams}
            attendanceRecords={sharedAttendanceRecords}
            leaveRequests={sharedLeaveRequests}
            currentUser={currentUser}
            authToken={backendSession?.token || ''}
            onAttendanceRecordsChange={setSharedAttendanceRecords}
            onLeaveRequestsChange={setSharedLeaveRequests}
          />
        ) : !isProfileView && activeItem.id === 'daily-reports' ? (
          <TeamDailyReportsPage
            user={currentUser}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            attendanceRecords={sharedAttendanceRecords}
            onAttendanceRecordsChange={setSharedAttendanceRecords}
            submittedReportsByKey={sharedEmployeeDailyReports}
            onSaveSubmittedReport={(key, report) =>
              setSharedEmployeeDailyReports((prev) => ({ ...prev, [key]: report }))
            }
            onNavigate={navigateTo}
            reportReviewsMap={sharedDailyReportReviews}
            onSaveReportReview={(reportId, note) =>
              setSharedDailyReportReviews((prev) => ({
                ...prev,
                [reportId]: { reviewed: true, note },
              }))
            }
            onLogActivity={appendDemoActivity}
            apiToken={backendSession?.token || ''}
            authToken={backendSession?.token || ''}
          />
        ) : !isProfileView && activeItem.id === 'meetings' ? (
          <MeetingsPage
            role={activeRole}
            meetings={sharedMeetings}
            employees={sharedEmployees}
            teams={sharedTeams}
            clients={sharedClients}
            tasks={sharedTasks}
            currentUser={currentUser}
            onMeetingsChange={setSharedMeetings}
            authToken={backendSession?.token || ''}
            meetingsLoadError={meetingsLoadError}
            onLogActivity={appendDemoActivity}
            openMeetingIdSignal={openMeetingIdSignal}
            onConsumeMeetingIdSignal={() => setOpenMeetingIdSignal(null)}
          />
        ) : !isProfileView && activeItem.id === 'content-calendar' ? (
          <ContentCalendarPage
            role={activeRole}
            items={sharedContentItems}
            clients={sharedClients}
            projects={sharedProjects}
            projectsLoadError={projectsLoadError}
            clientRecordsLoadError={clientRecordsLoadError}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            currentUser={currentUser}
            onItemsChange={setSharedContentItems}
            authToken={backendSession?.token || ''}
            contentLoadError={contentLoadError}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'clients' ? (
          <TeamProjectsClientsPage
            user={currentUser}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            clients={sharedClients}
            meetings={sharedMeetings}
            authToken={backendSession?.token || ''}
            onOpenTeamTask={(taskId) => navigateTo('tasks', { openTaskId: taskId })}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'growth-analytics' ? (
          <TeamAnalyticsPage
            user={currentUser}
            authToken={backendSession?.token || ''}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            clients={sharedClients}
            attendanceRecords={sharedAttendanceRecords}
            clientMetrics={sharedClientMetrics}
            onOpenTeamTask={(taskId) => navigateTo('tasks', { openTaskId: taskId })}
            onLogActivity={appendDemoActivity}
          />
        ) : isProfileView || isSettingsView ? (
          <SettingsPage
            key={`${activeRole}-${isProfileView ? 'profile-view' : `settings-${settingsInitialSection}-${settingsNavNonce}`}`}
            role={activeRole}
            initialSection={isProfileView ? 'profile' : settingsInitialSection}
            user={currentUser}
            organization={organizationSettings}
            notifications={notifications}
            notificationPreferences={notificationPrefs}
            apiLoading={settingsApiLoading}
            apiError={settingsApiError}
            unreadNotificationCount={backendSession?.token ? notificationUnreadCount : undefined}
            onDeleteNotification={handleDeleteNotification}
            onSaveProfile={(nextFields) => {
              if (backendSession?.token) return saveSettings({ profile: { name: nextFields.name, email: nextFields.email, phone: nextFields.phone, avatarUrl: nextFields.avatarUrl } });
              const mergedUser = { ...currentUser, ...nextFields };
              setUsersByRole((prev) => ({
                ...prev,
                [activeRole]: mergedUser,
              }));
              if (mergedUser.linkedEmployeeId) {
                handleEmployeesSync((prev) =>
                  prev.map((emp) =>
                    emp.id === mergedUser.linkedEmployeeId
                      ? {
                        ...emp,
                        fullName: mergedUser.name,
                        initials: mergedUser.initials,
                        email: mergedUser.email,
                        contactNumber: mergedUser.phone,
                        avatarUrl: mergedUser.avatarUrl,
                      }
                      : emp,
                  ),
                );
              }
              appendDemoActivity({
                module: 'Settings & Authorization',
                moduleRouteId: 'settings',
                activityType: 'Account & Role',
                actionDescription: `Updated profile information for ${mergedUser.name}.`,
                relatedEntityId: mergedUser.id,
                outcome: 'Success',
              });
            }}
            onToggleNotificationPreference={(prefId, channel) => {
              if (backendSession?.token) { const next = notificationPrefs.map((pref) => pref.id === prefId && !pref.mandatory ? { ...pref, [channel]: !pref[channel] } : pref); return saveSettings({ notificationPreferences: next }); }
              setNotificationPrefsByRole((prev) => ({
                ...prev,
                [activeRole]: (prev[activeRole] || []).map((pref) =>
                  pref.id === prefId && !pref.mandatory && channel
                    ? { ...pref, [channel]: !pref[channel] }
                    : pref,
                ),
              }));
            }}
            onMarkAllRead={handleMarkAllRead}
            onSelectNotification={handleSelectNotification}
            onLogout={handleLogout}
          />
        ) : !isProfileView && activeItem.id === 'meetings' ? (
          <MeetingsPage
            role={activeRole}
            meetings={sharedMeetings}
            employees={sharedEmployees}
            teams={sharedTeams}
            clients={sharedClients}
            tasks={sharedTasks}
            currentUser={currentUser}
            onMeetingsChange={setSharedMeetings}
            authToken={backendSession?.token || ''}
            meetingsLoadError={meetingsLoadError}
            onLogActivity={appendDemoActivity}
            openMeetingIdSignal={openMeetingIdSignal}
            onConsumeMeetingIdSignal={() => setOpenMeetingIdSignal(null)}
          />
        ) : !isProfileView && activeItem.id === 'content-calendar' ? (
          <ContentCalendarPage
            role={activeRole}
            items={sharedContentItems}
            clients={sharedClients}
            projects={sharedProjects}
            projectsLoadError={projectsLoadError}
            clientRecordsLoadError={clientRecordsLoadError}
            teams={sharedTeams}
            employees={sharedEmployees}
            tasks={sharedTasks}
            currentUser={currentUser}
            onItemsChange={setSharedContentItems}
            authToken={backendSession?.token || ''}
            contentLoadError={contentLoadError}
            onLogActivity={appendDemoActivity}
          />
        ) : !isProfileView && activeItem.id === 'teams' ? (
          <EmployeeMyTeamPage
            user={currentUser}
            authToken={backendSession?.token || ''}
            teams={sharedTeams}
            employees={sharedEmployees}
          />
        ) : isProfileView || isSettingsView ? (
          <SettingsPage
            key={`${activeRole}-${isProfileView ? 'profile-view' : `settings-${settingsInitialSection}-${settingsNavNonce}`}`}
            role={activeRole}
            initialSection={isProfileView ? 'profile' : settingsInitialSection}
            user={currentUser}
            organization={organizationSettings}
            notifications={notifications}
            notificationPreferences={notificationPrefs}
            apiLoading={settingsApiLoading}
            apiError={settingsApiError}
            unreadNotificationCount={backendSession?.token ? notificationUnreadCount : undefined}
            onDeleteNotification={handleDeleteNotification}
            onSaveProfile={(nextFields) => {
              if (backendSession?.token) return saveSettings({ profile: { name: nextFields.name, email: nextFields.email, phone: nextFields.phone, avatarUrl: nextFields.avatarUrl } });
              const mergedUser = { ...currentUser, ...nextFields };
              setUsersByRole((prev) => ({
                ...prev,
                [activeRole]: mergedUser,
              }));
              if (mergedUser.linkedEmployeeId) {
                handleEmployeesSync((prev) =>
                  prev.map((emp) =>
                    emp.id === mergedUser.linkedEmployeeId
                      ? {
                        ...emp,
                        fullName: mergedUser.name,
                        initials: mergedUser.initials,
                        email: mergedUser.email,
                        contactNumber: mergedUser.phone,
                        avatarUrl: mergedUser.avatarUrl,
                      }
                      : emp,
                  ),
                );
              }
              appendDemoActivity({
                module: 'Settings & Authorization',
                moduleRouteId: 'settings',
                activityType: 'Account & Role',
                actionDescription: `Updated profile information for ${mergedUser.name}.`,
                relatedEntityId: mergedUser.id,
                outcome: 'Success',
              });
            }}
            onToggleNotificationPreference={(prefId, channel) => {
              if (backendSession?.token) { const next = notificationPrefs.map((pref) => pref.id === prefId && !pref.mandatory ? { ...pref, [channel]: !pref[channel] } : pref); return saveSettings({ notificationPreferences: next }); }
              setNotificationPrefsByRole((prev) => ({
                ...prev,
                [activeRole]: (prev[activeRole] || []).map((pref) =>
                  pref.id === prefId && !pref.mandatory && channel
                    ? { ...pref, [channel]: !pref[channel] }
                    : pref,
                ),
              }));
            }}
            onMarkAllRead={handleMarkAllRead}
            onSelectNotification={handleSelectNotification}
            onLogout={handleLogout}
          />
        ) : (
          <ModulePlaceholder
            portalLabel={portalLabel}
            activeItem={activeItem}
            isProfileView={isProfileView}
            portalPath={buildPortalPath(activeRole, activeItemId, navItems)}
            user={currentUser}
            searchQuery={searchQuery}
            matchingModules={matchingModules}
            onSelectItem={navigateTo}
            onClearSearch={() => setSearchQuery('')}
            logoutNotice={false}
            onDismissLogoutNotice={() => setLogoutNotice(false)}
          />
        )
      ) : !isProfileView && activeItem.id === 'dashboard' ? (
        <SuperAdminDashboard
          user={currentUser}
          authToken={backendSession?.token || ''}
          serverToday={serverToday}
          meetings={sharedMeetings}
          employees={sharedEmployees}
          teams={sharedTeams}
          tasks={sharedTasks}
          clients={sharedClients}
          onboardingRequests={sharedOnboardingRequests}
          workRequests={sharedWorkRequests}
          activityLogs={sharedActivityLogs}
          attendanceRecords={sharedAttendanceRecords}
          searchQuery={searchQuery}
          onClearSearch={() => setSearchQuery('')}
          onNavigate={navigateTo}
        />
      ) : !isProfileView && activeItem.id === 'tasks' ? (
        <TaskManagementPage
          role={activeRole}
          authToken={backendSession?.token || ''}
          isLoadingTasks={tasksLoading}
          tasksLoadError={tasksLoadError}
          tasks={sharedTasks}
          clients={sharedClients}
          employees={sharedEmployees}
          currentUser={currentUser}
          onTasksChange={setSharedTasks}
          openCreateSignal={openTaskCreateSignal}
          onConsumeCreateSignal={() => setOpenTaskCreateSignal(false)}
          openTaskIdSignal={openTaskIdSignal}
          onConsumeTaskIdSignal={() => setOpenTaskIdSignal(null)}
        />
      ) : !isProfileView && activeItem.id === 'employees' ? (
        <EmployeeManagementPage
          role={activeRole}
          authToken={backendSession?.token || ''}
          isLoadingEmployees={employeesLoading}
          employeesLoadError={employeesLoadError}
          employees={sharedEmployees}
          onEmployeesChange={handleEmployeesSync}
          teams={sharedTeams}
          sharedTasks={sharedTasks}
        />
      ) : !isProfileView && activeItem.id === 'teams' ? (
        <TeamManagementPage
          role={activeRole}
          currentUser={currentUser}
          authToken={backendSession?.token || ''}
          teams={sharedTeams}
          employees={sharedEmployees}
          tasks={sharedTasks}
          onTeamsChange={setSharedTeams}
          onEmployeesChange={handleEmployeesSync}
          onTasksChange={setSharedTasks}
          onOpenTaskDetails={(taskId) => navigateTo('tasks', { openTaskId: taskId })}
        />
      ) : !isProfileView && activeItem.id === 'clients' ? (
        <ClientManagementPage
          key={clientInitialTab}
          role={activeRole}
          clients={sharedClients}
          onboardingRequests={sharedOnboardingRequests}
          workRequests={sharedWorkRequests}
          teams={sharedTeams}
          employees={sharedEmployees}
          tasks={sharedTasks}
          invoices={sharedInvoices}
          initialTab={clientInitialTab}
          onClientsChange={handleClientsSync}
          apiToken={backendSession?.token}
          clientRecordsLoadError={clientRecordsLoadError}
          onOnboardingChange={setSharedOnboardingRequests}
          onWorkRequestsChange={setSharedWorkRequests}
          onOpenTaskDetails={(taskId) => navigateTo('tasks', { openTaskId: taskId })}
        />
      ) : !isProfileView && activeItem.id === 'sales-pipeline' ? (
        <SalesPipelinePage
          leads={sharedLeads}
          employees={sharedEmployees}
          clients={sharedClients}
          onboardingRequests={sharedOnboardingRequests}
          onLeadsChange={setSharedLeads}
          apiToken={backendSession?.token}
          leadsLoadError={leadsLoadError}
          onQueueOnboardingRequest={async (lead) => {
            const nextNum =
              sharedOnboardingRequests.reduce((max, r) => {
                const parsed = Number(String(r.id).replace('ONB-', ''));
                return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
              }, 303) + 1;
            const request = {
              id: `ONB-${nextNum}`,
              leadId: lead.id,
              companyName: lead.companyName,
              contactPerson: lead.contactPerson,
              email: lead.email,
              phone: lead.phone,
              industry: lead.industry || 'Retail & E-Commerce',
              requestedServices: lead.services,
              website: lead.website || '',
              submittedDate: getTodayDateStr(),
              approvalStatus: 'Pending',
              source: `Sales Pipeline · Converted Lead ${lead.id}`,
              notes: lead.notes || 'Converted from Sales Pipeline; pending Admin approval.',
              rejectionReason: '',
            };
            if (backendSession?.token) await saveClientRecord(backendSession.token, 'onboarding', request);
            setSharedOnboardingRequests((prev) => [request, ...prev]);
            appendDemoActivity({
              module: 'Sales Pipeline',
              moduleRouteId: 'sales-pipeline',
              activityType: 'Approval & Decision',
              actionDescription: `Converted lead ${lead.companyName} (${lead.id}) and queued Onboarding Request ONB-${nextNum}.`,
              relatedEntityId: `ONB-${nextNum}`,
              outcome: 'Success',
              previousValues: { stage: lead.stage },
              updatedValues: { stage: 'Converted', onboardingStatus: 'Pending Approval' },
            });
            return request;
          }}
          onNavigateClientOnboarding={async () => {
            setOnboardingInviteFeedback({
              type: 'success',
              message: 'Invitation request was accepted by the email service. Delivery is not yet confirmed.',
            });
            navigateTo('clients', { initialTab: 'onboarding' });
          }}
        />
      ) : !isProfileView && activeItem.id === 'meetings' ? (
        <MeetingsPage
          meetings={sharedMeetings}
          employees={sharedEmployees}
          teams={sharedTeams}
          clients={sharedClients}
          currentUser={currentUser}
          onMeetingsChange={setSharedMeetings}
          authToken={backendSession?.token || ''}
          meetingsLoadError={meetingsLoadError}
          openMeetingIdSignal={openMeetingIdSignal}
          onConsumeMeetingIdSignal={() => setOpenMeetingIdSignal(null)}
        />
      ) : !isProfileView && activeItem.id === 'content-calendar' ? (
        <ContentCalendarPage
          role={activeRole}
          items={sharedContentItems}
          clients={sharedClients}
          projects={sharedProjects}
          projectsLoadError={projectsLoadError}
          clientRecordsLoadError={clientRecordsLoadError}
          teams={sharedTeams}
          employees={sharedEmployees}
          tasks={sharedTasks}
          currentUser={currentUser}
          onItemsChange={setSharedContentItems}
          authToken={backendSession?.token || ''}
          contentLoadError={contentLoadError}
        />
      ) : !isProfileView && activeItem.id === 'attendance' ? (
        <AttendanceLeavePage
          initialTab={attendanceModuleTab}
          serverToday={serverToday}
          initialRecordId={attendanceRecordIdSignal}
          initialLeaveRequestId={leaveRequestIdSignal}
          employees={sharedEmployees}
          teams={sharedTeams}
          attendanceRecords={sharedAttendanceRecords}
          leaveRequests={sharedLeaveRequests}
          currentUser={currentUser}
          authToken={backendSession?.token || ''}
          onAttendanceRecordsChange={setSharedAttendanceRecords}
          onLeaveRequestsChange={setSharedLeaveRequests}
        />
      ) : !isProfileView && activeItem.id === 'reviews-reports' ? (
        <ReviewsReportsPage
          role={activeRole}
          tasks={sharedTasks}
          employees={sharedEmployees}
          teams={sharedTeams}
          clients={sharedClients}
          attendanceRecords={sharedAttendanceRecords}
          currentUser={currentUser}
          onTasksChange={setSharedTasks}
          apiToken={backendSession?.token || ''}
        />
      ) : !isProfileView && activeItem.id === 'invoices-finance' ? (
        <InvoicesFinancePage
          invoices={sharedInvoices}
          clients={sharedClients}
          currentUser={currentUser}
          onInvoicesChange={setSharedInvoices}
          apiToken={backendSession?.token || ''}
          openInvoiceIdSignal={openInvoiceIdSignal}
        />
      ) : !isProfileView && activeItem.id === 'growth-analytics' ? (
        <GrowthAnalyticsPage
          role={activeRole}
          authenticatedClientId={currentUser.clientId || null}
          invoices={sharedInvoices}
          clients={sharedClients}
          leads={sharedLeads}
          tasks={sharedTasks}
          clientMetrics={sharedClientMetrics}
          currentUser={currentUser}
          onClientMetricsChange={setSharedClientMetrics}
          apiToken={backendSession?.token || ''}
        />
      ) : !isProfileView && activeItem.id === 'activity-logs' ? (
        <ActivityLogsPage
          role={activeRole}
          logs={sharedActivityLogs}
          loading={activityLogsLoading}
          error={activityLogsError}
          onRefresh={async () => {
            if (!backendSession?.token) return;
            setActivityLogsLoading(true);
            try {
              const latest = await fetchActivityLogs(backendSession.token);
              setSharedActivityLogs(latest);
              setActivityLogsError('');
            } catch (error) {
              setActivityLogsError(error.message || 'Unable to load Activity Logs.');
              throw error;
            } finally {
              setActivityLogsLoading(false);
            }
          }}
          onNavigateModule={(routeId) => navigateTo(routeId)}
        />
      ) : isProfileView || activeItem.id === 'settings' ? (
        <SettingsPage
          key={`${activeRole}-${isProfileView ? 'profile-view' : `settings-${settingsInitialSection}-${settingsNavNonce}`}`}
          role={activeRole}
          initialSection={isProfileView ? 'profile' : settingsInitialSection}
          user={currentUser}
          organization={organizationSettings}
          notifications={notifications}
          notificationPreferences={notificationPrefs}
          apiLoading={settingsApiLoading}
          apiError={settingsApiError}
          unreadNotificationCount={backendSession?.token ? notificationUnreadCount : undefined}
          onDeleteNotification={handleDeleteNotification}
          userAccounts={sharedUserAccounts}
          employees={sharedEmployees}
          teams={sharedTeams}
          clients={sharedClients}
          pendingOnboardingCount={
            sharedOnboardingRequests.filter((r) => r.approvalStatus === 'Pending').length
          }
          onCreateUserAccount={handleCreateUserAccount}
          onUserAccountAction={handleUserAccountAction}
          onDeleteUserAccount={handleDeleteUserAccount}
          onSaveProfile={(nextFields) => {
            if (backendSession?.token) return saveSettings({ profile: { name: nextFields.name, email: nextFields.email, phone: nextFields.phone, avatarUrl: nextFields.avatarUrl } });
            const mergedUser = { ...currentUser, ...nextFields };
            setUsersByRole((prev) => ({
              ...prev,
              [activeRole]: mergedUser,
            }));
            if (mergedUser.linkedEmployeeId) {
              handleEmployeesSync((prev) =>
                prev.map((emp) =>
                  emp.id === mergedUser.linkedEmployeeId
                    ? {
                      ...emp,
                      fullName: mergedUser.name,
                      initials: mergedUser.initials,
                      email: mergedUser.email,
                      contactNumber: mergedUser.phone,
                      avatarUrl: mergedUser.avatarUrl,
                    }
                    : emp,
                ),
              );
            }
            appendDemoActivity({
              module: 'Settings & Authorization',
              moduleRouteId: 'settings',
              activityType: 'Account & Role',
              actionDescription: `Updated profile information for ${mergedUser.name}.`,
              relatedEntityId: mergedUser.id,
              outcome: 'Success',
            });
          }}
          onSaveOrganization={(nextOrg) => {
            setOrganizationSettings(nextOrg);
            appendDemoActivity({
              module: 'Settings & Authorization',
              moduleRouteId: 'settings',
              activityType: 'Account & Role',
              actionDescription: `Updated organization settings for ${nextOrg.organizationName}.`,
              relatedEntityId: 'ORG-BIZTASK',
              outcome: 'Success',
            });
          }}
          onToggleNotificationPreference={(prefId, channel) => {
            if (backendSession?.token) {
              const next = notificationPrefs.map((pref) => pref.id === prefId && !pref.mandatory ? { ...pref, [channel]: !pref[channel] } : pref);
              return saveSettings({ notificationPreferences: next });
            }
            setNotificationPrefsByRole((prev) => ({
              ...prev,
              [activeRole]: (prev[activeRole] || []).map((pref) =>
                pref.id === prefId && !pref.mandatory && channel
                  ? { ...pref, [channel]: !pref[channel] }
                  : pref,
              ),
            }));
          }}
          onMarkAllRead={handleMarkAllRead}
          onSelectNotification={handleSelectNotification}
          onLogout={handleLogout}
        />
      ) : (
        <ModulePlaceholder
          portalLabel={portalLabel}
          activeItem={activeItem}
          isProfileView={isProfileView}
          portalPath={buildPortalPath(activeRole, activeItemId, navItems)}
          user={currentUser}
          searchQuery={searchQuery}
          matchingModules={matchingModules}
          onSelectItem={navigateTo}
          onClearSearch={() => setSearchQuery('')}
          logoutNotice={false}
          onDismissLogoutNotice={() => setLogoutNotice(false)}
        />
      )}
    </DashboardLayout>
  );
}
