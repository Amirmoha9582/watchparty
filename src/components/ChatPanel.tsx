import { Crown, Send, SmilePlus, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../types/room';

const QUICK_EMOJIS = ['❤️', '😂', '😮', '🔥', '👏', '😢', '🍿'];

interface ChatPanelProps {
  messages: ChatMessage[];
  selfId: string;
  onSendMessage: (text: string, kind: 'chat' | 'emoji') => void;
  translucent?: boolean;
}

export function ChatPanel({
  messages,
  selfId,
  onSendMessage,
  translucent = false,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSendMessage(trimmed, 'chat');
    setText('');
    setShowEmojiPicker(false);
  };

  const formatClock = (ts: number) => {
    try {
      return new Intl.DateTimeFormat('fa-IR', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(ts);
    } catch {
      return '';
    }
  };

  return (
    <div
      className={`flex flex-col h-full min-h-0 ${
        translucent
          ? 'bg-zinc-950/85 backdrop-blur-xl text-zinc-100'
          : 'bg-zinc-950 text-zinc-100'
      }`}
    >
      {/* Messages List */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 text-zinc-500">
            <p className="text-xs sm:text-sm font-medium text-zinc-400">
              هنوز پیامی ارسال نشده
            </p>
            <p className="text-[11px] mt-1 leading-relaxed">
              پیام‌ها و ایموجی‌ها اینجا دیده می‌شوند و در حالت تمام‌صفحه فقط به‌صورت حباب کوتاه و بدون مزاحمت ظاهر می‌شوند.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.kind === 'system') {
              return (
                <div key={msg.id} className="flex justify-center my-1">
                  <span className="px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800/80 text-[11px] text-zinc-400">
                    {msg.text}
                  </span>
                </div>
              );
            }

            const isSelf = msg.senderId === selfId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isSelf ? 'items-start' : 'items-end'}`}
              >
                <div className="flex items-center gap-1.5 mb-0.5 px-1">
                  {msg.senderRole === 'host' ? (
                    <Crown className="w-3 h-3 text-amber-400" />
                  ) : (
                    <User className="w-3 h-3 text-sky-400" />
                  )}
                  <span className="text-[11px] font-medium text-zinc-400">
                    {isSelf ? 'شما' : msg.senderName}
                  </span>
                  <span className="text-[10px] text-zinc-600">
                    {formatClock(msg.timestamp)}
                  </span>
                </div>

                {msg.kind === 'emoji' ? (
                  <div className="text-3xl px-2 py-0.5 select-none">{msg.text}</div>
                ) : (
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed break-words ${
                      isSelf
                        ? 'bg-rose-600/90 text-white rounded-tr-sm'
                        : 'bg-zinc-800/95 text-zinc-100 rounded-tl-sm border border-zinc-700/60'
                    }`}
                  >
                    {msg.text}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick Emoji Bar */}
      {showEmojiPicker && (
        <div className="px-3 py-2 border-t border-zinc-800/80 bg-zinc-900/70 flex items-center justify-between gap-1 overflow-x-auto">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onSendMessage(emoji, 'emoji')}
              className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-zinc-800 active:scale-90 text-xl transition shrink-0"
              title={`ارسال ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Input Area */}
      <form
        onSubmit={handleSubmit}
        className="p-2.5 pb-safe border-t border-zinc-800/90 bg-zinc-900/60 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={() => setShowEmojiPicker((v) => !v)}
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition shrink-0 ${
            showEmojiPicker
              ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
              : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
          }`}
          title="ایموجی سریع"
        >
          <SmilePlus className="w-5 h-5" />
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="پیام بنویسید..."
          maxLength={400}
          className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500 transition"
        />

        <button
          type="submit"
          disabled={!text.trim()}
          className="w-10 h-10 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:hover:bg-rose-600 text-white flex items-center justify-center transition shrink-0 active:scale-95"
          title="ارسال"
        >
          <Send className="w-4 h-4 -rotate-90 rtl:rotate-180" />
        </button>
      </form>
    </div>
  );
}
