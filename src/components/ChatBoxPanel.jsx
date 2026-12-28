import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, Trash2, ChevronDown, ChevronUp } from 'lucide-react';

function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ChatBoxPanel({
  targets,
  activeTarget,
  onChangeTarget,
  targetLabel,
  messages,
  onSendMessage,
  onClearMessages,
  inModal = false,
}) {
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(true);
  const [unread, setUnread] = useState(0);
  const prevCountRef = useRef(0);
  const listRef = useRef(null);

  const enabled = Boolean(activeTarget);
  const visibleMessages = activeTarget
    ? messages.filter((m) => m.channel === activeTarget)
    : messages;

  // Track unread messages while collapsed
  useEffect(() => {
    const incomingCount = visibleMessages.filter((m) => !m.self).length;
    if (!open && incomingCount > prevCountRef.current) {
      setUnread((u) => u + (incomingCount - prevCountRef.current));
    }
    prevCountRef.current = incomingCount;
  }, [visibleMessages, open]);

  // Reset unread count when opened and keep scrolled to bottom
  useEffect(() => {
    if (open) {
      setUnread(0);
      if (listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    }
  }, [open, visibleMessages.length]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !enabled) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  return (
    <div className={inModal ? 'space-y-3' : 'rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden'}>
      <div className={inModal ? 'flex flex-wrap items-center justify-between gap-3' : 'p-4 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-3'}>
        {inModal ? (
          <p className="text-xs text-slate-500">
            {enabled
              ? `Chat directly with ${targetLabel || 'the connected device'} over this session.`
              : 'Connect to a PC (or have a viewer connect to this PC) to chat.'}
          </p>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-2 text-left cursor-pointer"
          >
            <MessageSquare className="w-4 h-4 text-indigo-600 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">Session Chat</h2>
                {unread > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#f43e63] text-white text-[10px] font-bold">
                    {unread}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {enabled
                  ? `Chat directly with ${targetLabel || 'the connected device'} over this session.`
                  : 'Connect to a PC (or have a viewer connect to this PC) to chat.'}
              </p>
            </div>
          </button>
        )}

        <div className="flex items-center gap-2">
          {targets.length > 1 && (
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
              {targets.map((target) => (
                <button
                  key={target.id}
                  type="button"
                  onClick={() => onChangeTarget(target.id)}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                    activeTarget === target.id
                      ? 'bg-white text-indigo-600 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {target.label}
                </button>
              ))}
            </div>
          )}

          {visibleMessages.length > 0 && (
            <button
              type="button"
              onClick={onClearMessages}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
              title="Clear chat history"
              aria-label="Clear chat history"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          {!inModal && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              aria-label={open ? 'Collapse chat' : 'Expand chat'}
            >
              {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {(inModal || open) && (
        <div className={inModal ? 'space-y-3' : 'border-t border-slate-100 px-4 sm:px-5 pb-4 pt-3 space-y-3'}>
          <div
            ref={listRef}
            className={`${inModal ? 'h-72 sm:h-80' : 'h-56'} overflow-y-auto rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5`}
          >
            {visibleMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 gap-1.5">
                <MessageSquare className="w-6 h-6 text-slate-300" />
                <span>
                  {enabled ? 'No messages yet. Say hello!' : 'Waiting for an active connection...'}
                </span>
              </div>
            ) : (
              visibleMessages.map((msg) => (
                <div
                  key={`${msg.channel}-${msg.id}`}
                  className={`flex flex-col ${msg.self ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mb-0.5 px-1">
                    <span className="font-semibold text-slate-600">
                      {msg.self ? 'You' : msg.senderName}
                    </span>
                    <span>{formatTime(msg.timestamp)}</span>
                  </div>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      msg.self
                        ? 'bg-gradient-to-r from-[#6366f1] to-[#8b5cf6] text-white rounded-br-sm'
                        : 'bg-[#eff3ff] text-slate-800 border border-indigo-100 rounded-bl-sm'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              id="rd-chat-input"
              name="chatMessage"
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!enabled}
              maxLength={2000}
              placeholder={enabled ? 'Type a message...' : 'Connect first to chat'}
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-50 disabled:text-slate-400"
            />
            <button
              type="submit"
              disabled={!enabled || !draft.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-sm font-semibold px-4 py-2.5 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
