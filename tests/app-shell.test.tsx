import { describe, it, expect } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { App, APP_SHELL_TITLE, SIMULATION_DISCLOSURE } from '../client/src/app';
import { afterEach } from 'vitest';

afterEach(cleanup);

describe('app shell', () => {
  it('renders the app shell with visible title', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', { level: 1, name: APP_SHELL_TITLE }),
    ).toBeTruthy();
  });

  it('shows the training-simulation disclosure', () => {
    render(<App />);
    expect(
      screen.getAllByText(SIMULATION_DISCLOSURE).length,
    ).toBeGreaterThanOrEqual(1);
  });
});
