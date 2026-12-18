import { describe, it, expect } from 'vitest';
import { isServerRejection, problemMessage } from './problem-message';

const zincRejection = {
  type: 'https://api.zinc.test/docs/nitroso/zinc/api/v1/insufficient_refundable_pool',
  title: 'Insufficient refundable pool',
  status: 400,
  detail: 'The refundable pool does not cover the amount',
};

describe('problemMessage', () => {
  it('uses the server detail when there is one', () => {
    expect(problemMessage(zincRejection, 'fallback')).toBe('The refundable pool does not cover the amount');
  });

  it('falls back when the detail is missing, empty or not a string (zinc 500 has none)', () => {
    expect(problemMessage({ title: 'An error occurred while processing your request.', status: 500 }, 'fb')).toBe('fb');
    expect(problemMessage({ detail: '   ' }, 'fb')).toBe('fb');
    expect(problemMessage({ detail: 42 as unknown as string }, 'fb')).toBe('fb');
    expect(problemMessage(null, 'fb')).toBe('fb');
    expect(problemMessage(undefined, 'fb')).toBe('fb');
  });

  it("falls back for client-side problems (local_* and 'none'), even though they carry a detail", () => {
    for (const id of ['local_exception_error', 'local_string_error', 'local_unknown_error']) {
      expect(
        problemMessage({ type: `https://x.test/docs/a/b/c/d/v1/${id}`, detail: 'Unknown client error' }, 'fb'),
      ).toBe('fb');
    }
    expect(problemMessage({ type: 'none', detail: 'Error parsed not registered' }, 'fb')).toBe('fb');
  });
});

describe('isServerRejection', () => {
  it('is true for a zinc 4xx with its own message', () => {
    expect(isServerRejection(zincRejection)).toBe(true);
  });

  it('is false for 5xx, even with a detail', () => {
    expect(isServerRejection({ ...zincRejection, status: 500 })).toBe(false);
    expect(isServerRejection({ ...zincRejection, status: 503 })).toBe(false);
  });

  it('is false for client-side (local_*) problems — network errors and unparseable bodies', () => {
    for (const id of ['local_exception_error', 'local_string_error', 'local_unknown_error']) {
      expect(isServerRejection({ ...zincRejection, type: `https://x.test/docs/a/b/c/d/v1/${id}` })).toBe(false);
    }
    expect(isServerRejection({ ...zincRejection, type: 'none' })).toBe(false);
  });

  it('is false for a 4xx without a usable message, or no problem at all', () => {
    expect(isServerRejection({ ...zincRejection, detail: '' })).toBe(false);
    expect(isServerRejection({ type: zincRejection.type, status: 400 })).toBe(false);
    expect(isServerRejection({ ...zincRejection, status: undefined })).toBe(false);
    expect(isServerRejection(null)).toBe(false);
  });
});
