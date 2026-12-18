import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { renderWithProviders, screen } from '@/test/render';
import { ChangePasswordDialog } from './ChangePasswordDialog';

/**
 * The dialog is opened from the top bar, which has `backdrop-blur-xl`. A
 * `position: fixed` overlay inside an element with a backdrop filter is fixed
 * to that element, not the viewport: rendered inline it was clipped to the
 * 56px bar, showing only its title. It must render outside the bar, inside
 * the theme wrapper (so it keeps the theme's tokens).
 */
function TopBar({ themed }: { themed: boolean }) {
  const [open, setOpen] = useState(false);
  const bar = (
    <header className="fixed backdrop-blur-xl">
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open ? <ChangePasswordDialog onClose={() => setOpen(false)} /> : null}
    </header>
  );
  return themed ? <div data-public-theme="follow">{bar}</div> : bar;
}

describe('ChangePasswordDialog', () => {
  it('opens outside the blurred top bar, inside the theme wrapper', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TopBar themed />);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog.closest('header')).toBeNull();
    expect(dialog.closest('[data-public-theme]')).not.toBeNull();
    // The whole form is there, not just the title.
    expect(dialog.querySelectorAll('input[type="password"]')).toHaveLength(3);
  });

  it('falls back to the document body where there is no theme wrapper', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TopBar themed={false} />);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog.closest('header')).toBeNull();
    expect(document.body.contains(dialog)).toBe(true);
  });
});
