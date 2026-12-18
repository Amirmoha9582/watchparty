import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';

class MockBroadcastChannel {
  onmessage: ((event: MessageEvent) => void) | null = null;
  postMessage() {}
  close() {}
  addEventListener() {}
  removeEventListener() {}
}

describe('Cinema Sync UI & UX Flows', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('validates empty display name in Lobby and creates a Host room cleanly', () => {
    render(<App />);

    // Submitting without name shows Persian validation error
    fireEvent.click(screen.getByRole('button', { name: 'ساخت اتاق و ورود به سینما' }));
    expect(screen.getByRole('alert')).toHaveTextContent('نام نمایشی');

    // Fill name and movie title -> enters RoomView
    fireEvent.change(screen.getByLabelText('نام شما در اتاق'), {
      target: { value: 'امیر' },
    });
    fireEvent.change(screen.getByLabelText('نام فیلم یا عنوان اتاق (اختیاری)'), {
      target: { value: 'Interstellar' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ساخت اتاق و ورود به سینما' }));

    expect(screen.getByText('Interstellar')).toBeInTheDocument();
    expect(screen.getByText('امیر (شما)')).toBeInTheDocument();
    expect(screen.getByText('میزبان')).toBeInTheDocument();

    // Empty video state shows both Source & Subtitle actions with no playback bar overlap
    expect(screen.getByText('هنوز فیلمی انتخاب نشده است')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'انتخاب فیلم برای پخش' })).toBeInTheDocument();
    expect(screen.queryByLabelText('موقعیت زمانی فیلم')).not.toBeInTheDocument();
  });

  it('auto-selects Guest tab with pre-filled code from invite URL (?room=CINE99)', () => {
    window.history.replaceState({}, '', '/?room=cine99&title=Dune');
    render(<App />);

    const codeInput = screen.getByLabelText('کد اتاق (یا لینک دعوت را باز کنید)') as HTMLInputElement;
    expect(codeInput.value).toBe('CINE99');

    fireEvent.change(screen.getByLabelText('نام شما در اتاق'), {
      target: { value: 'سارا' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ورود به اتاق تماشا' }));

    expect(screen.getByText('Dune')).toBeInTheDocument();
    expect(screen.getByText('سارا (شما)')).toBeInTheDocument();
    expect(screen.getByText('مهمان')).toBeInTheDocument();
  });

  it('sends live chat messages & quick emojis and opens Source & Subtitle modals', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('نام شما در اتاق'), {
      target: { value: 'امیر' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ساخت اتاق و ورود به سینما' }));

    // Send text message
    const chatInput = screen.getByPlaceholderText('پیام بنویسید...');
    fireEvent.change(chatInput, { target: { value: 'فیلم رو شروع کنیم؟' } });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال' }));
    expect(screen.getByText('فیلم رو شروع کنیم؟')).toBeInTheDocument();

    // Reply to the message
    fireEvent.click(screen.getByRole('button', { name: 'پاسخ به این پیام' }));
    expect(screen.getByText('پاسخ به شما')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('پاسخ به شما...'), {
      target: { value: 'بله بریم!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال' }));
    expect(screen.getByText('بله بریم!')).toBeInTheDocument();

    // Open emoji picker and send quick reaction
    fireEvent.click(screen.getByRole('button', { name: 'ایموجی سریع' }));
    fireEvent.click(screen.getByTitle('ارسال ❤️'));
    expect(screen.getAllByText('❤️')).toHaveLength(2);

    // Open Source Modal and validate URL check
    fireEvent.click(screen.getByRole('button', { name: 'انتخاب فیلم برای پخش' }));
    expect(screen.getByRole('dialog', { name: 'انتخاب منبع فیلم' })).toBeInTheDocument();

    const urlInput = screen.getByLabelText('لینک مستقیم فایل ویدیو');
    fireEvent.change(urlInput, { target: { value: 'not-a-valid-url' } });
    fireEvent.click(screen.getByRole('button', { name: 'پخش برای هر دو نفر' }));
    expect(screen.getByText('فرمت آدرس لینک معتبر نیست.')).toBeInTheDocument();

    // Use sample link button and submit
    fireEvent.click(screen.getByRole('button', { name: 'لینک تست' }));
    fireEvent.click(screen.getByRole('button', { name: 'پخش برای هر دو نفر' }));

    // Now player controls bar should appear (slider present!)
    expect(screen.getByLabelText('موقعیت زمانی فیلم')).toBeInTheDocument();

    // Open Subtitle Modal from player controls and adjust timing offset
    fireEvent.click(screen.getAllByRole('button', { name: 'تنظیمات زیرنویس' })[0]);
    expect(screen.getByRole('dialog', { name: 'تنظیمات زیرنویس' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+0.5s' }));
    expect(screen.getByTitle('ریست زمان به صفر')).toHaveTextContent('+0.5s');

    // Close modal and test keyboard shortcut 'c' (toggle subtitles) + leave room
    fireEvent.click(screen.getByRole('button', { name: 'بستن' }));
    fireEvent.keyDown(window, { key: 'c' });
    expect(screen.getByText('زیرنویس خاموش شد')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('خروج از اتاق'));
    expect(screen.getByRole('button', { name: 'ساخت اتاق و ورود به سینما' })).toBeInTheDocument();
  });
});
