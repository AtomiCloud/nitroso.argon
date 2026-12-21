import { describe, expect, it } from 'vitest';
import FilterBarFixture from './FilterBar.fixture.svelte';

type Renderable = { render(props: { withAction?: boolean }): { html: string } };
const render = (withAction = true) => (FilterBarFixture as unknown as Renderable).render({ withAction }).html;

describe('list filter bar', () => {
  it('preserves search, selected filters, primary action and help in reading order', () => {
    const html = render();
    const markers = ['aria-label="Search"', 'aria-label="Status"', '>Create</button>', 'Dates use Singapore time.'];
    const positions = markers.map(marker => html.indexOf(marker));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(html).toContain('data-testid="filters"');
    expect(html).toContain('value="existing search"');
    expect(html).toMatch(/<option[^>]*selected/);
  });

  it('supports a filter-only view without adding a primary action', () => {
    const html = render(false);
    expect(html).toContain('aria-label="Status"');
    expect(html).not.toContain('>Create</button>');
  });
});
