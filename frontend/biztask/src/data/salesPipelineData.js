import { CLIENT_SERVICES } from './clientManagementData';

/**
 * Centralized Sales Pipeline mock data and helpers.
 * Shares employee representative data and hands off Converted leads to
 * Client Management Onboarding Requests without auto-activating client accounts.
 */

export const PIPELINE_STAGES = [
  'New',
  'Contacted',
  'Interested',
  'Converted',
  'Lost',
];

export const LEAD_SOURCES = [
  'Website Form',
  'LinkedIn',
  'Referral',
  'Cold Outreach',
  'Partner',
  'WhatsApp Inquiry',
];

export const LEAD_PRIORITIES = ['High', 'Medium', 'Low'];
export const AVAILABLE_SERVICES = CLIENT_SERVICES;
export const PIPELINE_REFERENCE_TODAY = '2026-12-18';

export const STAGE_COLUMN_STYLES = {
  New: { badgeBg: 'bg-[#CBD9E6]', borderAccent: 'border-t-[#7FA3C7]' },
  Contacted: { badgeBg: 'bg-[#E5D9E9]', borderAccent: 'border-t-[#B49BC4]' },
  Interested: { badgeBg: 'bg-[#F5D66F]/75', borderAccent: 'border-t-[#D8B342]' },
  Converted: { badgeBg: 'bg-[#D7E8DC]', borderAccent: 'border-t-[#5FA878]' },
  Lost: { badgeBg: 'bg-[#E4E1E0]', borderAccent: 'border-t-[#8A8A85]' },
};

/**
 * Filters active employees from shared Employee Management data eligible to own leads.
 */
export function getEligibleSalesReps(employees) {
  if (!Array.isArray(employees)) return [];
  return employees.filter(
    (emp) =>
      emp.status === 'Active' &&
      (emp.role === 'Employee' || emp.role === 'Team Lead') &&
      (emp.department === 'Sales & BD' || emp.department === 'Growth Marketing'),
  );
}

export function isFollowUpOverdue(lead, referenceDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) {
  if (!lead || !lead.followUpDate) return false;
  if (lead.stage === 'Converted' || lead.stage === 'Lost') return false;
  return lead.followUpDate < referenceDate;
}

export function formatCurrencyINR(amount) {
  if (amount === null || amount === undefined || amount === '') return '—';
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return '—';
  return `₹${num.toLocaleString('en-IN')}`;
}

export function computePipelineMetrics(leads) {
  const totalLeads = leads.length;
  const openLeads = leads.filter(
    (l) => l.stage === 'New' || l.stage === 'Contacted' || l.stage === 'Interested',
  ).length;
  const convertedLeads = leads.filter((l) => l.stage === 'Converted').length;
  const conversionRate =
    totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 1000) / 10 : 0;

  return {
    totalLeads,
    openLeads,
    convertedLeads,
    conversionRate,
  };
}

export function validateLeadForm(form, existingLeads, editingLeadId = null) {
  const errors = {};
  const company = (form.companyName || '').trim();
  const contact = (form.contactPerson || '').trim();
  const email = (form.email || '').trim().toLowerCase();
  const phone = (form.phone || '').trim();

  if (!company) errors.companyName = 'Company name is required.';
  if (!contact) errors.contactPerson = 'Contact person name is required.';

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!email) {
    errors.email = 'Email address is required.';
  } else if (!emailRegex.test(email)) {
    errors.email = 'Enter a valid email address.';
  } else if (
    existingLeads.some(
      (l) => l.email.toLowerCase() === email && l.id !== editingLeadId,
    )
  ) {
    errors.email = 'A lead with this email already exists.';
  }

  const digits = phone.replace(/[\s\-()+]/g, '');
  if (!phone) {
    errors.phone = 'Phone number is required.';
  } else if (!/^\d{10,15}$/.test(digits)) {
    errors.phone = 'Enter a valid 10–15 digit phone number.';
  } else if (
    existingLeads.some(
      (l) =>
        l.phone.replace(/[\s\-()+]/g, '') === digits && l.id !== editingLeadId,
    )
  ) {
    errors.phone = 'A lead with this phone number already exists.';
  }

  if (!form.leadSource) errors.leadSource = 'Lead source is required.';
  if (!form.services || form.services.length === 0) {
    errors.services = 'Select at least one interested service.';
  }
  if (!form.assignedRepId) {
    errors.assignedRepId = 'Assign a sales representative.';
  }
  if (
    form.estimatedValue !== '' &&
    form.estimatedValue !== null &&
    (Number.isNaN(Number(form.estimatedValue)) || Number(form.estimatedValue) < 0)
  ) {
    errors.estimatedValue = 'Enter a valid non-negative deal value.';
  }

  return errors;
}

export const INITIAL_LEADS = [
  {
    id: 'LD-501',
    companyName: 'Solstice Foods',
    contactPerson: 'Ritwik Sen',
    email: 'ritwik@solsticefoods.in',
    phone: '+91 98201 51001',
    industry: 'Retail & E-Commerce',
    website: 'https://solsticefoods.in',
    leadSource: 'Website Form',
    services: ['Brand Identity', 'Social Media'],
    estimatedValue: 240000,
    assignedRepId: 'EMP-1025',
    assignedRepName: 'Arjun Kapoor',
    followUpDate: '2026-12-19',
    followUpNote: 'Share festive campaign scope deck',
    priority: 'High',
    stage: 'New',
    notes: 'Requested quick turnaround for January launch.',
    lostReason: '',
    queuedForOnboarding: false,
    createdAt: '2026-12-17T09:30:00Z',
    communicationHistory: [
      { id: 'cm-1', channel: 'Form Inquiry', summary: 'Submitted website inquiry for Brand Identity & Social Media.', timestamp: 'Dec 17, 2026 · 9:30 AM' },
    ],
    timeline: [
      { id: 'lt-1', text: 'Lead created from Website Form and assigned to Arjun Kapoor.', timestamp: 'Dec 17, 2026 · 9:30 AM' },
    ],
  },
  {
    id: 'LD-502',
    companyName: 'Aether MedTech',
    contactPerson: 'Dr. Kavita Rao',
    email: 'kavita@aethermed.io',
    phone: '+91 98201 51002',
    industry: 'Healthcare & Wellness',
    website: 'https://aethermed.io',
    leadSource: 'LinkedIn',
    services: ['SEO & Content', 'Lead Generation'],
    estimatedValue: 380000,
    assignedRepId: 'EMP-1015',
    assignedRepName: 'Neha Verma',
    followUpDate: '2026-12-17',
    followUpNote: 'Confirm compliance review call time',
    priority: 'High',
    stage: 'Contacted',
    notes: 'Interested in 6-month organic lead growth retainer.',
    lostReason: '',
    queuedForOnboarding: false,
    createdAt: '2026-12-14T11:15:00Z',
    communicationHistory: [
      { id: 'cm-2', channel: 'Discovery Call', summary: 'Initial 20-minute qualification call completed by Neha Verma.', timestamp: 'Dec 15, 2026 · 3:00 PM' },
    ],
    timeline: [
      { id: 'lt-2', text: 'Moved from New to Contacted after LinkedIn outreach.', timestamp: 'Dec 15, 2026 · 3:10 PM' },
    ],
  },
  {
    id: 'LD-503',
    companyName: 'Nimbus Mobility',
    contactPerson: 'Harshvardhan Kulkarni',
    email: 'harsh@nimbusmobility.com',
    phone: '+91 98201 51003',
    industry: 'Logistics & Supply Chain',
    website: 'https://nimbusmobility.com',
    leadSource: 'Referral',
    services: ['Portal & Ops Setup', 'Paid Ads'],
    estimatedValue: 450000,
    assignedRepId: 'EMP-1025',
    assignedRepName: 'Arjun Kapoor',
    followUpDate: '2026-12-20',
    followUpNote: 'Review revised commercial proposal',
    priority: 'High',
    stage: 'Interested',
    notes: 'Referred by Verve Logistics; strong Q1 budget alignment.',
    lostReason: '',
    queuedForOnboarding: false,
    createdAt: '2026-12-10T10:00:00Z',
    communicationHistory: [
      { id: 'cm-3', channel: 'Proposal Sent', summary: 'Shared commercial proposal and onboarding timeline.', timestamp: 'Dec 14, 2026 · 5:20 PM' },
    ],
    timeline: [
      { id: 'lt-3', text: 'Moved to Interested after positive proposal feedback.', timestamp: 'Dec 15, 2026 · 11:00 AM' },
    ],
  },
  {
    id: 'LD-504',
    companyName: 'Vanguard Edusystems',
    contactPerson: 'Snehal Patwardhan',
    email: 'snehal@vanguarded.in',
    phone: '+91 98201 51004',
    industry: 'EdTech',
    website: 'https://vanguarded.in',
    leadSource: 'Partner',
    services: ['SEO & Content', 'Social Media'],
    estimatedValue: 290000,
    assignedRepId: 'EMP-1013',
    assignedRepName: 'Ananya Sharma',
    followUpDate: '2026-12-22',
    followUpNote: 'Schedule Q1 content kickoff workshop',
    priority: 'Medium',
    stage: 'Interested',
    notes: 'Evaluating annual vs quarterly retainer options.',
    lostReason: '',
    queuedForOnboarding: false,
    createdAt: '2026-12-11T14:20:00Z',
    communicationHistory: [
      { id: 'cm-4', channel: 'Follow-up Note', summary: 'Client requested sample monthly reporting template.', timestamp: 'Dec 16, 2026 · 1:40 PM' },
    ],
    timeline: [
      { id: 'lt-4', text: 'Moved to Interested by Ananya Sharma.', timestamp: 'Dec 16, 2026 · 1:45 PM' },
    ],
  },
  {
    id: 'LD-505',
    companyName: 'Lumen Wellness Studio',
    contactPerson: 'Priyanka Shah',
    email: 'priyanka@lumenwellness.in',
    phone: '+91 98201 88412',
    industry: 'Healthcare & Wellness',
    website: 'https://lumenwellness.in',
    leadSource: 'Website Form',
    services: ['SEO & Content', 'Social Media'],
    estimatedValue: 210000,
    assignedRepId: 'EMP-1015',
    assignedRepName: 'Neha Verma',
    followUpDate: '2026-12-17',
    followUpNote: 'Submitted Google Form for onboarding review',
    priority: 'Medium',
    stage: 'Converted',
    notes: 'Converted lead; queued in Client Management Onboarding Requests.',
    lostReason: '',
    queuedForOnboarding: true,
    createdAt: '2026-12-06T09:15:00Z',
    communicationHistory: [
      { id: 'cm-5', channel: 'Onboarding Handoff', summary: 'Client submitted Google Form details for Admin approval.', timestamp: 'Dec 17, 2026 · 4:10 PM' },
    ],
    timeline: [
      { id: 'lt-5', text: 'Marked Converted and queued for Client Onboarding approval.', timestamp: 'Dec 17, 2026 · 4:10 PM' },
    ],
  },
  {
    id: 'LD-506',
    companyName: 'Boreal Craft Roasters',
    contactPerson: 'Kabir Mehta',
    email: 'kabir@borealcraft.in',
    phone: '+91 98201 51006',
    industry: 'Retail & E-Commerce',
    website: 'https://borealcraft.in',
    leadSource: 'WhatsApp Inquiry',
    services: ['Brand Identity', 'Paid Ads'],
    estimatedValue: 165000,
    assignedRepId: 'EMP-1024',
    assignedRepName: 'Rohan Desai',
    followUpDate: '2026-12-21',
    followUpNote: 'Send introductory portfolio deck',
    priority: 'Medium',
    stage: 'New',
    notes: 'Looking for D2C packaging & ad creative support.',
    lostReason: '',
    queuedForOnboarding: false,
    createdAt: '2026-12-18T08:45:00Z',
    communicationHistory: [],
    timeline: [
      { id: 'lt-6', text: 'New lead logged from WhatsApp Inquiry.', timestamp: 'Dec 18, 2026 · 8:45 AM' },
    ],
  },
  {
    id: 'LD-507',
    companyName: 'Trident BuildCorp',
    contactPerson: 'Manish Deshpande',
    email: 'manish@tridentbuild.in',
    phone: '+91 98201 51007',
    industry: 'Manufacturing',
    website: '',
    leadSource: 'Cold Outreach',
    services: ['Lead Generation'],
    estimatedValue: 190000,
    assignedRepId: 'EMP-1025',
    assignedRepName: 'Arjun Kapoor',
    followUpDate: '2026-12-23',
    followUpNote: 'Reconnect after year-end board meeting',
    priority: 'Low',
    stage: 'Contacted',
    notes: 'Initial deck shared; awaiting budget confirmation.',
    lostReason: '',
    queuedForOnboarding: false,
    createdAt: '2026-12-12T15:00:00Z',
    communicationHistory: [
      { id: 'cm-7', channel: 'Intro Outreach', summary: 'Shared B2B lead generation case study.', timestamp: 'Dec 13, 2026 · 10:20 AM' },
    ],
    timeline: [
      { id: 'lt-7', text: 'Moved to Contacted by Arjun Kapoor.', timestamp: 'Dec 13, 2026 · 10:25 AM' },
    ],
  },
  {
    id: 'LD-508',
    companyName: 'Zenith Retail Mart',
    contactPerson: 'Pooja Chawla',
    email: 'pooja@zenithmart.in',
    phone: '+91 98201 51008',
    industry: 'Retail & E-Commerce',
    website: 'https://zenithmart.in',
    leadSource: 'Referral',
    services: ['Paid Ads'],
    estimatedValue: 140000,
    assignedRepId: 'EMP-1015',
    assignedRepName: 'Neha Verma',
    followUpDate: '2026-12-10',
    followUpNote: '',
    priority: 'Low',
    stage: 'Lost',
    notes: 'Evaluated Q4 paid media retainer.',
    lostReason: 'Selected an in-house agency for Q1 budget cycle.',
    queuedForOnboarding: false,
    createdAt: '2026-12-01T12:00:00Z',
    communicationHistory: [
      { id: 'cm-8', channel: 'Status Update', summary: 'Client confirmed hiring an in-house coordinator.', timestamp: 'Dec 11, 2026 · 2:00 PM' },
    ],
    timeline: [
      { id: 'lt-8', text: 'Marked Lost (In-house hiring for Q1).', timestamp: 'Dec 11, 2026 · 2:05 PM' },
    ],
  },
];
