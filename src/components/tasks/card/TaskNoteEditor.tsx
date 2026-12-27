import React from 'react';
import { LayoutList } from 'lucide-react';
import type { TaskItem, CustomList } from '../../../models/Task';

interface TaskNoteEditorProps {
  task: TaskItem;
  isEditingNote: boolean;
  isEditingTitle: boolean;
  editNote: string;
  setEditNote: (v: string) => void;
  handleNoteSubmit: () => void;
  startEditingNote: () => void;
  isEffectivelyDone: boolean;
  lists?: CustomList[];
  onNavigateView?: (viewId: string) => void;
}

export const TaskNoteEditor: React.FC<TaskNoteEditorProps> = ({
  task,
  isEditingNote,
  isEditingTitle,
  editNote,
  setEditNote,
  handleNoteSubmit,
  startEditingNote,
  isEffectivelyDone,
  lists,
  onNavigateView
}) => {
  if (!task.description && !isEditingNote && !isEditingTitle) {
    return null;
  }

  return (
    <div className="task-note">
      {isEditingNote ? (
        <textarea
          className="task-note-textarea"
          ref={(el) => {
            if (el && isEditingNote) {
              setTimeout(() => {
                el.focus();
                el.style.height = 'auto';
                el.style.height = `${el.scrollHeight}px`;
              }, 50);
            }
          }}
          value={editNote}
          autoFocus
          placeholder="Añadir nota"
          onChange={e => {
            setEditNote(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${e.target.scrollHeight}px`;
          }}
          onBlur={handleNoteSubmit}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleNoteSubmit();
            }
          }}
          onClick={e => e.stopPropagation()}
          onPointerDown={e => e.stopPropagation()}
          onPointerDownCapture={e => e.stopPropagation()}
          onFocus={e => {
            const val = e.target.value;
            e.target.value = '';
            e.target.value = val;
          }}
        />
      ) : (
        <span
          className="task-note-preview"
          onClick={(e) => { e.stopPropagation(); startEditingNote(); }}
        >
          {task.description ? (
            task.description.split(/(https?:\/\/[^\s]+|app:\/\/[^\s]+)/g).map((part, i) => {
              const isCareLink = part.startsWith('app://list/care') || (part.includes('icloud.com/reminders') && part.includes('Care'));
              const isAppList = part.startsWith('app://list/');
              if (isCareLink || isAppList) {
                const targetListId = isCareLink ? 'care' : part.replace('app://list/', '');
                const targetList = lists?.find(l => l.id === targetListId);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onNavigateView?.(`list_${targetListId}`);
                    }}
                    className="task-note-link"
                  >
                    <LayoutList size={12} />
                    <span>Abrir lista {targetList?.name || targetListId}</span>
                  </button>
                );
              }
              if (part.startsWith('app://')) {
                return null;
              }
              if (part.match(/^https?:\/\//)) {
                return (
                  <a key={i} href={part} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                    {part}
                  </a>
                );
              }
              return part;
            })
          ) : (!isEffectivelyDone ? 'Añadir nota' : '')}
        </span>
      )}
    </div>
  );
};
