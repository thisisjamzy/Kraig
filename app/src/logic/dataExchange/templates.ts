'use client';

// Empty workbooks for Settings > Data's Download template (brief 3 Dec
// 2026, data workflow): the same sheets, Lists and Instructions for AI as
// an export, with no rows, for a person or an AI to fill in from nothing.

import { buildTimeExport, defaultWeek, INCLUDE_ALL } from '@/src/shared/exchange/timeExport';
import { hoursFromSettings } from '@/src/shared/exchange/workingHours';
import { localParts } from '@/src/shared/exchange/dateTime';

export async function downloadTimeTemplate(timeZone: string, currency: string, now = new Date()) {
  const built = buildTimeExport({
    week: defaultWeek(localParts(now, timeZone).date), timeZone, currency, exportId: 'template', now, hours: hoursFromSettings({}), include: INCLUDE_ALL,
    areaIds: null, areas: [], folders: [], projects: [], tasks: [], events: [], priorities: [],
  });
  built.workbook.fileName = 'dreda-time-template.xlsx';
  const { workbookBytes, saveFile } = await import('@/src/shared/exchange/exportWorkbook');
  saveFile(await workbookBytes(built.workbook), built.workbook.fileName);
}

export { downloadMoneyTemplate } from '@/src/logic/moneyExchange/useMoneyExchange';
