import { useState } from 'react'
import { usePersonaStore } from '../store/usePersonaStore'
import type { Memory } from '../personas/nori-life'

const names = { 事实: 'Fact', 偏好: 'Preference', 共同经历: 'Together', 心情: 'Feeling', 约定: 'Plan' }
function Note({ note, zh }: { note: Memory; zh: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  const update = usePersonaStore((s) => s.updateLife)
  const save = (text?: string) => {
    update((life) => ({
      ...life,
      memories: life.memories.flatMap((m) =>
        m.id !== note.id
          ? [m]
          : text
            ? [{ ...m, text, key: text, source: 'manual', at: Date.now() }]
            : [],
      ),
    }))
    setDraft(null)
  }
  return (
    <li>
      <small>
        {zh ? note.kind : names[note.kind]} ·{' '}
        {new Date(note.at).toLocaleDateString(zh ? 'zh-CN' : 'en-US')}
      </small>
      {draft === null ? (
        <>
          <span>{note.text}</span>
          <button type="button" onClick={() => setDraft(note.text)}>
            {zh ? '编辑' : 'Edit'}
          </button>
          <button type="button" onClick={() => save()}>
            {zh ? '删除' : 'Delete'}
          </button>
        </>
      ) : (
        <>
          <input
            aria-label={zh ? '记忆内容' : 'Memory text'}
            maxLength={120}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="button" disabled={!draft.trim()} onClick={() => save(draft.trim())}>
            {zh ? '保存' : 'Save'}
          </button>
          <button type="button" onClick={() => setDraft(null)}>
            {zh ? '取消' : 'Cancel'}
          </button>
        </>
      )}
    </li>
  )
}
export function NoriMemory({ zh }: { zh: boolean }) {
  const life = usePersonaStore((s) => s.noriLife)
  const update = usePersonaStore((s) => s.updateLife)
  return (
    <section className="nori-memory">
      <details>
        <summary>
          {zh ? 'Nori 的长期记忆' : 'Nori’s memories'} · {life.memories.length}
        </summary>
        <p>
          {zh
            ? '从对话中提取，相关时才参考。编辑或删除不会改动原聊天。'
            : 'Relevant notes from this chat. Editing or removing a note keeps the original messages.'}
        </p>
        {life.memories.length === 0 ? (
          <p>{zh ? '还没有记下的事。' : 'No notes yet.'}</p>
        ) : (
          <ul>
            {life.memories
              .slice()
              .reverse()
              .map((note) => (
                <Note key={note.id + note.at} note={note} zh={zh} />
              ))}
          </ul>
        )}
      </details>
      <label>
        <input
          type="checkbox"
          checked={life.showScores}
          onChange={(e) => update((l) => ({ ...l, showScores: e.target.checked }))}
        />
        {zh ? '显示 Nori 的关系数值' : 'Show Nori’s relationship scores'}
      </label>
      <label>
        <input
          type="checkbox"
          checked={life.proactive}
          onChange={(e) => update((l) => ({ ...l, proactive: e.target.checked }))}
        />
        {zh ? '允许 Nori 偶尔主动说话' : 'Allow occasional messages from Nori'}
      </label>
      <p>
        {zh
          ? '桌面应用内，白天聊天停顿后，最多每天额外调用一次 API。只发送屋内生活记录。'
          : 'Desktop only. Up to one extra daytime API call per day after a pause. Only home life records are shared.'}
      </p>
    </section>
  )
}
