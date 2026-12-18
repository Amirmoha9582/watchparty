import { Crown, Reply, Send, SmilePlus, User, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChatMessage, ChatMessageReply } from '../types/room';

const QUICK_EMOJIS = ['❤️', '😂', '😮', '🔥', '👏', '😢', '🍿', '😍', '🤯', '👍'];

interface ChatPanelProps {
  messages: ChatMessage[];
  selfId: string;
  onSendMessage: (text: string, kind: 'chat' | 'emoji', replyTo?: ChatMessageReply) => void;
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
  const [replyTarget, setReplyTarget] = useState<ChatMessageReply | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleStartReply = (msg: ChatMessage) => {
    const label = msg.senderId === selfId ? 'شما' : msg.senderName;
    setReplyTarget({
      id: msg.id,
      senderName: label,
      text: msg.text,
    });
    inputRef.current?.focus();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSendMessage(trimmed, 'chat', replyTarget || undefined);
    setText('');
    setReplyTarget(null);
    setShowEmojiPicker(false);
  };

  const handleSendEmoji = (emoji: string) => {
    onSendMessage(emoji, 'emoji', replyTarget || undefined);
    setReplyTarget(null);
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
        translucent ? 'bg-black/95 text-zinc-100' : 'bg-black text-zinc-100'
      }`}
    >
      {/* Messages List */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-1.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 text-zinc-500">
            <p className="text-xs sm:text-sm font-medium text-zinc-400">
              هنوز پیامی ارسال نشده
            </p>
            <p className="text-[11px] mt-1 leading-relaxed max-w-xs">
              پیام‌ها و ایموجی‌ها اینجا دیده می‌شوند. روی دکمه پاسخ کنار هر پیام بزنید تا رویش ریپلای کنید.
            </p>
          </div>
        ) : (
          messages.map((msg, index) => {
            if (msg.kind === 'system') {
              return (
                <div key={msg.id} className="flex justify-center py-1">
                  <span className="px-3 py-1 rounded-full bg-zinc-950 border border-zinc-800/80 text-[11px] text-zinc-400 text-center">
                    {msg.text}
                  </span>
                </div>
              );
            }

            const prev = index > 0 ? messages[index - 1] : null;
            const isGrouped =
              Boolean(prev) &&
              prev!.kind !== 'system' &&
              prev!.senderId === msg.senderId &&
              msg.timestamp - prev!.timestamp < 60_000;

            const isSelf = msg.senderId === selfId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isSelf ? 'items-start' : 'items-end'} ${
                  isGrouped ? 'mt-0.5' : 'mt-2'
                }`}
              >
                {!isGrouped && (
                  <div className="flex items-center gap-1.5 mb-1 px-1">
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
                )}

                <div
                  className={`flex items-end gap-1.5 max-w-[92%] group ${
                    isSelf ? 'flex-row' : 'flex-row-reverse'
                  }`}
                >
                  {msg.kind === 'emoji' ? (
                    <div className="flex flex-col items-start">
                      {msg.replyTo && (
                        <div className="mb-1 px-2 py-1 rounded-lg bg-zinc-900 border-r-2 border-rose-400/80 text-[10px] text-zinc-400 max-w-[200px] truncate">
                          <span className="text-rose-300 font-semibold ml-1">
                            {msg.replyTo.senderName}:
                          </span>
                          {msg.replyTo.text}
                        </div>
                      )}
                      <div className="text-3xl px-2 py-0.5 select-none">{msg.text}</div>
                    </div>
                  ) : (
                    <div
                      onDoubleClick={() => handleStartReply(msg)}
                      className={`rounded-2xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed break-words shadow-sm ${
                        isSelf
                          ? 'bg-rose-600/90 text-white rounded-tr-sm'
                          : 'bg-zinc-900 text-zinc-100 rounded-tl-sm border border-zinc-800'
                      }`}
                    >
                      {msg.replyTo && (
                        <div
                          className={`mb-1.5 px-2.5 py-1 rounded-lg border-r-2 text-[11px] max-w-full ${
                            isSelf
                              ? 'bg-black/25 border-white/60 text-rose-100'
                              : 'bg-black/50 border-rose-400/80 text-zinc-300'
                          }`}
                        >
                          <div className="font-bold text-[10px] opacity-90">
                            {msg.replyTo.senderName}
                          </div>
                          <div className="truncate opacity-85">{msg.replyTo.text}</div>
                        </div>
                      )}
                      {msg.text}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => handleStartReply(msg)}
                    className="w-7 h-7 rounded-lg bg-zinc-950/90 border border-zinc-800/80 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 flex items-center justify-center shrink-0 transition opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                    title="پاسخ به این پیام"
                    aria-label="پاسخ به این پیام"
                  >
                    <Reply className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick Emoji Bar */}
      {showEmojiPicker && (
        <div className="px-2.5 py-2 border-t border-zinc-900 bg-black flex items-center gap-1 overflow-x-auto">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleSendEmoji(emoji)}
              className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-zinc-900 active:scale-90 text-xl transition shrink-0"
              title={`ارسال ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* Reply Preview Bar */}
      {replyTarget && (
        <div className="px-3 py-2 border-t border-zinc-900 bg-zinc-950 flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2 border-r-2 border-rose-500 pr-2.5">
            <Reply className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold text-rose-400">
                پاسخ به {replyTarget.senderName}
              </div>
              <div className="text-xs text-zinc-300 truncate">{replyTarget.text}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="w-7 h-7 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 flex items-center justify-center shrink-0"
            aria-label="لغو پاسخ"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Input Area */}
      <form
        onSubmit={handleSubmit}
        className="p-2 sm:p-2.5 pb-safe border-t border-zinc-900 bg-black flex items-center gap-2 shrink-0"
      >
        <button
          type="button"
          onClick={() => setShowEmojiPicker((v) => !v)}
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition shrink-0 ${
            showEmojiPicker
              ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
              : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
          }`}
          title="ایموجی سریع"
          aria-label="ایموجی سریع"
        >
          <SmilePlus className="w-5 h-5" />
        </button>

        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={replyTarget ? `پاسخ به ${replyTarget.senderName}...` : 'پیام بنویسید...'}
          maxLength={400}
          className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500 transition"
        />

        <button
          type="submit"
          disabled={!text.trim()}
          className="w-10 h-10 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:hover:bg-rose-600 text-white flex items-center justify-center transition shrink-0 active:scale-95"
          title="ارسال"
          aria-label="ارسال"
        >
          <Send className="w-4 h-4 rtl:-scale-x-100" />
        </button>
      </form>
    </div>
  );
}
