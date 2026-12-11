'use client';

/**
 * V1.5 · 批次 5：轻量表情面板（不引第三方依赖）。
 * 只负责「选一个表情」，插入光标位置由调用方处理。
 */
export const EMOJI_LIST: string[] = [
  '😀', '😄', '😊', '🙂', '😉', '😍', '🥰', '😘',
  '😂', '🤣', '😅', '🙈', '😎', '🤔', '😐', '😴',
  '😢', '😭', '😤', '😡', '🤯', '😳', '🥺', '🤗',
  '👍', '👎', '👌', '🤝', '🙏', '👏', '💪', '✌️',
  '❤️', '💔', '🔥', '🎉', '✅', '❌', '⚠️', '❓',
  '💡', '📌', '📎', '📷', '💰', '🚀', '⏳', '🙏',
];

export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <div
      role="dialog"
      aria-label="表情面板"
      className="grid w-64 grid-cols-8 gap-1 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
    >
      {EMOJI_LIST.map((emoji, i) => (
        <button
          key={`${emoji}-${i}`}
          type="button"
          aria-label={`表情 ${emoji}`}
          className="flex h-7 w-7 items-center justify-center rounded text-lg leading-none hover:bg-slate-100"
          onClick={() => onPick(emoji)}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
