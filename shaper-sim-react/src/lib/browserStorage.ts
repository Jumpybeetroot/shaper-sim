/**
 * Safe localStorage wrappers that never throw.
 * localStorage can be blocked (private browsing, quota exceeded, iframe sandboxing)
 * and these wrappers ensure the app degrades gracefully.
 */

export function safeStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeStorageRemove(key: string): boolean {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
