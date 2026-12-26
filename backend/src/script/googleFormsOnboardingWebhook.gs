/**
 * Install this as an installable On form submit trigger on the Google Form's
 * response spreadsheet. Set the two script properties documented in README.
 */
function syncBizTaskOnboardingResponse(e) {
  if (!e || !e.range || !e.source || !e.namedValues) {
    throw new Error('Expected a Google Sheets installable form-submit event.');
  }
  const properties = PropertiesService.getScriptProperties();
  const endpoint = properties.getProperty('BIZTASK_ONBOARDING_WEBHOOK_URL');
  const secret = String(properties.getProperty('BIZTASK_ONBOARDING_WEBHOOK_SECRET') || '').trim();
  if (!endpoint || !secret) {
    throw new Error('Set BIZTASK_ONBOARDING_WEBHOOK_URL and BIZTASK_ONBOARDING_WEBHOOK_SECRET in Script Properties.');
  }
  const responseId = [e.source.getId(), e.range.getSheet().getSheetId(), e.range.getRow()].join(':');
  const response = UrlFetchApp.fetch(endpoint, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-google-forms-secret': secret },
    payload: JSON.stringify({
      responseId,
      submittedAt: new Date().toISOString(),
      answers: e.namedValues,
    }),
    muteHttpExceptions: true,
  });
  const status = response.getResponseCode();
  if (status < 200 || status >= 300) {
    throw new Error(`BizTask onboarding sync failed (HTTP ${status}): ${response.getContentText()}`);
  }
}
