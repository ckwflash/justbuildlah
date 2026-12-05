import { describe, it, expect } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { AppShell, APP_SHELL_TITLE } from '../client/src/app';
import { afterEach } from 'vitest';

afterEach(cleanup);

describe('app shell', () => {
  it('renders the app shell with visible title', () => {
    render(<AppShell />);
    expect(
      screen.getByRole('heading', { level: 1, name: APP_SHELL_TITLE }),
    ).toBeTruthy();
  });

  it('shows the training-simulation disclosure', () => {
    render(<AppShell />);
    expect(
      screen.getByText(/Training simulation — all people and organisations are fictional\./),
    ).toBeTruthy();
  });
});
