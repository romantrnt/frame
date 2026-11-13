import { fireEvent, render, screen, act } from '@testing-library/react';
import { vi, it, expect, beforeEach, afterEach } from 'vitest';
import CinemaIntro from '../src/components/intro/CinemaIntro';

vi.mock('three', () => ({
  WebGLRenderer: class {
    constructor() {
      throw new Error('No WebGL');
    }
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
  document.body.style.overflow = '';
  document.documentElement.classList.remove('reduce-motion');
});
afterEach(() => {
  vi.useRealTimers();
});

it('offers skip immediately, restores focus and overflow, and completes once', async () => {
  const button = document.createElement('button');
  document.body.appendChild(button);
  button.focus();
  document.body.style.overflow = 'auto';
  const complete = vi.fn();
  render(<CinemaIntro onComplete={complete} />);
  expect(document.body.style.overflow).toBe('hidden');
  fireEvent.click(screen.getByRole('button', { name: 'Пропустить' }));
  expect(complete).toHaveBeenCalledTimes(1);
  expect(document.body.style.overflow).toBe('auto');
  expect(document.activeElement).toBe(button);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(complete).toHaveBeenCalledTimes(1);
  button.remove();
});

it('finishes on time when WebGL fails', async () => {
  const complete = vi.fn();
  render(<CinemaIntro onComplete={complete} />);
  await act(() => vi.advanceTimersByTimeAsync(3799));
  expect(complete).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(complete).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.body.style.overflow).toBe('');
});

it('accepts Escape through native dialog cancellation', () => {
  const complete = vi.fn();
  render(<CinemaIntro onComplete={complete} />);
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { bubbles: false, cancelable: true }));
  expect(complete).toHaveBeenCalledOnce();
});

it('cancels its deadline on unmount without reporting completion', async () => {
  const complete = vi.fn();
  const { unmount } = render(<CinemaIntro onComplete={complete} />);
  unmount();
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(complete).not.toHaveBeenCalled();
  expect(document.body.style.overflow).toBe('');
});

it('finishes when the app motion preference changes during the animation', async () => {
  const complete = vi.fn();
  render(<CinemaIntro onComplete={complete} />);
  await act(async () => {
    document.documentElement.classList.add('reduce-motion');
  });
  expect(complete).toHaveBeenCalledOnce();
});
