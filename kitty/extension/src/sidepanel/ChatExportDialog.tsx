import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { stripAction } from '../shared/actions';
import type { ChatMessage } from '../shared/chat';
import { chatExportTurns, selectedChatMarkdown, toggleChatTurn } from '../shared/chat-export';

interface Props {
  messages: readonly ChatMessage[];
  onDownload: (markdown: string) => void;
  onClose: () => void;
}

// CSS line clamping alone leaves the entire reply in the checkbox's accessible name.
function snippet(text: string): string {
  const chars = Array.from(text);
  return chars.length > 72 ? chars.slice(0, 72).join('') + '…' : text;
}

export function ChatExportDialog({ messages, onDownload, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Keep the preview and file identical even if a reply is still streaming.
  const [turns, setTurns] = useState(() => chatExportTurns(messages));
  const markdown = selectedChatMarkdown(turns);
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);

  function download(): void {
    if (!markdown) return;
    onDownload(markdown);
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} class="chat-export" aria-labelledby="export-title" onClose={onClose}>
      <header>
        <h2 id="export-title">Download chat</h2>
        <span class="small muted" role="status">{turns.filter((turn) => turn.selected).length} of {turns.length} selected</span>
      </header>
      <div class="export-turns">
        {turns.map(({ question, answer, selected }, i) => (
          <label key={i}>
            <input
              type="checkbox"
              autofocus={i === 0}
              checked={selected}
              onChange={() => setTurns((current) => toggleChatTurn(current, i))}
            />
            <span>
              <strong class="export-snippet">{i + 1}. {snippet(question.content)}</strong>
              <span class="export-snippet muted">{snippet(stripAction(answer.content)) || 'No answer text'}</span>
              <span class="small muted">
                {answer.status !== 'done' && <strong>{answer.status} · </strong>}
                {answer.sources.length} {answer.sources.length === 1 ? 'source' : 'sources'}
              </span>
            </span>
          </label>
        ))}
      </div>
      <details>
        <summary>Preview Markdown</summary>
        {markdown ? <pre class="small">{markdown}</pre> : <span class="muted">No turns selected.</span>}
      </details>
      <div class="row">
        <button type="button" class="ghost" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" disabled={!markdown} onClick={download}>Download</button>
      </div>
    </dialog>
  );
}
