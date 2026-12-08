// M2.9 (ADR 0028): the public search this tab last came from, kept in sessionStorage (per tab, no
// cookie, nothing personal: only the anonymous search log id). An order click sends it; the server
// counts it as from search only if that search is real and recent.
const KEY = 'stylist.search.ref';

/** A click on a search result: remember its search for this tab. */
export function rememberSearch(logId: string): void {
  try {
    sessionStorage.setItem(KEY, logId);
  } catch {
    // Storage blocked: the click is an ordinary one.
  }
}

/** The tab's last search log id, or null. */
export function searchRef(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return v && /^\d{1,18}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}
