/** A personal activity export as a JSON file. Nothing leaves the browser:
 * the data was already returned to this person by their own export read. */
export function activityExportFilename(exportedAt: string): string {
  return `my-activity-${exportedAt.slice(0, 10)}.json`;
}

export function downloadActivityExport(exported: {
  exportedAt: string;
  retentionDays: number;
  events: readonly unknown[];
}) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(exported, null, 2)], {
      type: 'application/json;charset=utf-8',
    }),
  );
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = activityExportFilename(exported.exportedAt);
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
