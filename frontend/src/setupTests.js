import '@testing-library/jest-dom';
import { vi } from 'vitest';
import './tests/setup';

// Polyfill localStorage when Node 24's experimental global stub shadows jsdom without --localstorage-file
const createMemoryStorage = () => {
  let store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key) {
      const k = String(key);
      return store.has(k) ? store.get(k) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
  };
};

const hasWorkingLocalStorage = () => {
  try {
    return typeof globalThis.localStorage?.getItem === 'function'
      && typeof globalThis.localStorage?.setItem === 'function'
      && typeof globalThis.localStorage?.removeItem === 'function';
  } catch {
    return false;
  }
};

if (!hasWorkingLocalStorage()) {
  const memoryStorage = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: memoryStorage,
    configurable: true,
    writable: true,
  });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
  }
}

// Mock ResizeObserver for D3 / Charts if needed
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Clean up mocks and storage after each test
afterEach(() => {
  vi.clearAllMocks();
  try {
    globalThis.localStorage?.clear?.();
  } catch {
    // ignore storage errors
  }
});
