import { useState } from 'react';
import { validateOrganizationForm } from '../../data/settingsNotificationsData';
import { IconLock } from '../icons/NavIcons';

/**
 * Authorized Organization details panel. Excludes invented registration numbers,
 * GSTIN, or banking fields, and allows edits only when permitted by role policy.
 */
export default function OrganizationSettingsPanel({
  organization,
  canEdit,
  onSaveOrganization,
}) {
  const [form, setForm] = useState(organization);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canEdit) return;
    const validationErrors = validateOrganizationForm(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    try {
      const saved = await onSaveOrganization({
        organizationName: form.organizationName.trim(),
        contactEmail: form.contactEmail.trim(),
        contactPhone: form.contactPhone.trim(),
        website: form.website.trim(),
        address: form.address.trim(),
      });
      if (!saved) throw new Error('Organization details were not saved.');
      setForm(saved.organization || form);
      setErrors({});
      setNotice('Organization details saved.');
    } catch (error) {
      setNotice(error.message || 'Unable to save organization details.');
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-[16px] border border-[#E4E1E0] bg-white p-5 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E4E1E0] pb-3.5">
        <div>
          <h3 className="text-[16px] font-semibold text-[#292929]">Organization Settings</h3>
          <p className="mt-0.5 text-[12px] text-[#666662]">
            Authorized business contact details displayed across BizTask modules.
          </p>
        </div>
        {!canEdit && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F8F8F6] border border-[#E4E1E0] px-2.5 py-0.5 text-[11px] font-medium text-[#52524E]">
            <IconLock className="w-[11px] h-[11px]" />
            Read-Only
          </span>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-[12px] border border-[#C3DEC9] bg-[#D7E8DC]/55 px-3.5 py-2.5 text-[12px] text-[#1F4A2E]"
        >
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="org-name" className="block text-[12px] font-medium text-[#292929] mb-1">
            Organization Name <span className="text-[#8E2A2A]">*</span>
          </label>
          <input
            id="org-name"
            type="text"
            disabled={!canEdit}
            value={form.organizationName}
            onChange={(e) => setForm((p) => ({ ...p, organizationName: e.target.value }))}
            className="h-[40px] w-full rounded-[12px] border border-[#E4E1E0] px-3.5 text-[13px] disabled:bg-[#F8F8F6]"
          />
          {errors.organizationName && (
            <p className="mt-1 text-[11px] text-[#8E2A2A]">{errors.organizationName}</p>
          )}
        </div>

        <div>
          <label htmlFor="org-email" className="block text-[12px] font-medium text-[#292929] mb-1">
            Business Contact Email <span className="text-[#8E2A2A]">*</span>
          </label>
          <input
            id="org-email"
            type="email"
            disabled={!canEdit}
            value={form.contactEmail}
            onChange={(e) => setForm((p) => ({ ...p, contactEmail: e.target.value }))}
            className="h-[40px] w-full rounded-[12px] border border-[#E4E1E0] px-3.5 text-[13px] disabled:bg-[#F8F8F6]"
          />
          {errors.contactEmail && (
            <p className="mt-1 text-[11px] text-[#8E2A2A]">{errors.contactEmail}</p>
          )}
        </div>

        <div>
          <label htmlFor="org-phone" className="block text-[12px] font-medium text-[#292929] mb-1">
            Contact Number <span className="text-[#8E2A2A]">*</span>
          </label>
          <input
            id="org-phone"
            type="tel"
            disabled={!canEdit}
            value={form.contactPhone}
            onChange={(e) => setForm((p) => ({ ...p, contactPhone: e.target.value }))}
            className="h-[40px] w-full rounded-[12px] border border-[#E4E1E0] px-3.5 text-[13px] disabled:bg-[#F8F8F6]"
          />
          {errors.contactPhone && (
            <p className="mt-1 text-[11px] text-[#8E2A2A]">{errors.contactPhone}</p>
          )}
        </div>

        <div>
          <label htmlFor="org-website" className="block text-[12px] font-medium text-[#292929] mb-1">
            Website
          </label>
          <input
            id="org-website"
            type="url"
            disabled={!canEdit}
            value={form.website}
            onChange={(e) => setForm((p) => ({ ...p, website: e.target.value }))}
            className="h-[40px] w-full rounded-[12px] border border-[#E4E1E0] px-3.5 text-[13px] disabled:bg-[#F8F8F6]"
          />
          {errors.website && <p className="mt-1 text-[11px] text-[#8E2A2A]">{errors.website}</p>}
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="org-address" className="block text-[12px] font-medium text-[#292929] mb-1">
            Business Address
          </label>
          <input
            id="org-address"
            type="text"
            disabled={!canEdit}
            value={form.address}
            onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
            className="h-[40px] w-full rounded-[12px] border border-[#E4E1E0] px-3.5 text-[13px] disabled:bg-[#F8F8F6]"
          />
        </div>
      </div>

      <p className="rounded-[12px] border border-[#E4E1E0] bg-[#F8F8F6] px-3.5 py-2.5 text-[11px] text-[#52524E]">
        Statutory registration identifiers, tax IDs, and banking details are managed securely in
        billing settings.
      </p>

      {canEdit && (
        <div className="flex justify-end border-t border-[#E4E1E0] pt-4">
          <button
            type="submit"
            className="h-[36px] rounded-[8px] bg-[#292929] px-5 text-[12px] font-medium text-white hover:bg-[#3A3A3A] cursor-pointer"
          >
            Save Organization
          </button>
        </div>
      )}
    </form>
  );
}
