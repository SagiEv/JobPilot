import './tests/polyfillStorage';
import '@testing-library/jest-dom';
import { vi } from 'vitest';
import './tests/setup';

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
