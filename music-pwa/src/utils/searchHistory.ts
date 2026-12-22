const STORAGE_KEY = 'vybeon_search_history'
const MAX_HISTORY = 10

export function loadSearchHistory(): string[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function addSearchHistory(query: string): string[] {
  const cleaned = query.trim()
  if (!cleaned || typeof localStorage === 'undefined') return loadSearchHistory()
  const next = [cleaned, ...loadSearchHistory().filter((q) => q.toLowerCase() !== cleaned.toLowerCase())].slice(0, MAX_HISTORY)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
  return next
}

export function clearSearchHistory(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore
  }
}
