// What the pages need to draw the groups and the lecture library. The API (/api/site) and the build (the copy
// that lets a first visit draw before the free API host wakes up) both use it, so they always agree.
const listKeys = ['subjects', 'lectures', 'advising', 'official', 'contacts'];

// Year roots come from the Drive catalog with fixed names and order (see scripts/update-drive-catalog.py).
// A dashboard lecture entry that points at one of those roots (or at a year's source folder, marked
// with `by`) is the same folder, so it is not listed twice.
export function sitePayload(db, catalog) {
  const rootUrls = new Set(
    catalog
      .filter(
        (item) => item.type === 'folder' && (['المجلد الرئيسي', 'Year root'].includes(item.note) || item.by),
      )
      .map((item) => item.url),
  );
  const extraLectures = (db.lectures || []).filter(
    (item) => !Array.isArray(item.folders) && !rootUrls.has(item.url),
  );
  const driveFiles = [
    ...catalog,
    ...extraLectures.map((item) => ({
      ...item,
      id: item.id || item.url,
      type: 'file',
      file: true,
      categoryEn: item.categoryEn || item.category || '',
    })),
  ];
  return { ...db, driveFiles, driveCount: driveFiles.length };
}
export const siteFlags = (accounts) => ({
  firebaseAuthEnabled: accounts,
  // Firebase SMS needs the paid Blaze plan; keep phone sign-in hidden unless explicitly enabled.
  phoneAuthEnabled: accounts && process.env.PHONE_AUTH_ENABLED === 'true',
});
// The first-visit copies: `light` has everything but the Drive library (about 17 KB), `full` has it all.
export function siteSnapshots(db, catalog, accounts) {
  const full = { ...sitePayload(db, catalog), ...siteFlags(accounts) };
  const light = { ...siteFlags(accounts), driveCount: full.driveCount, partial: true };
  for (const key of listKeys) light[key] = full[key] || [];
  return { light, full };
}
