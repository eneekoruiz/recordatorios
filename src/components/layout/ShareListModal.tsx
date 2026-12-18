import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { syncManager } from '../../sync/syncManager';
import type { CustomList, ListSection, TaskItem } from '../../models/Task';

const API_BASE = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '' : 'http://localhost:3001');

interface ShareListModalProps {
  isOpen: boolean;
  listId: string | null;
  listName: string;
  onClose: () => void;
}

export function ShareListModal({ isOpen, listId, listName, onClose }: ShareListModalProps) {
  const token = useAppStore((state) => state.token);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen || !listId) return;
    let cancelled = false;

    const generateLink = async () => {
      setLoading(true);
      setError(null);
      setShareUrl(null);
      setCopied(false);

      try {
        await syncManager.syncNow();
        const res = await fetch(`${API_BASE}/api/share/generate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({ listId }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudo generar el enlace compartido');
        }
        if (!cancelled) {
          setShareUrl(`${window.location.origin}/?share=${data.token}`);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error generando enlace');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    generateLink();
    return () => {
      cancelled = true;
    };
  }, [isOpen, listId, token]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        className="premium-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      >
        <motion.section
          className="premium-sheet"
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.97 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="premium-sheet-icon accent">
            <Share2 size={22} />
          </div>
          <button className="premium-sheet-close" onClick={onClose} aria-label="Cerrar">
            <X size={20} />
          </button>

          <div className="premium-sheet-copy">
            <span className="premium-eyebrow">Compartir lista</span>
            <h2>{listName}</h2>
            <p>
              Cualquier usuario autenticado con este enlace podrá previsualizar e importar una copia
              de esta lista con sus secciones y recordatorios.
            </p>
          </div>

          <div style={{ marginTop: 20 }}>
            {loading && (
              <div style={{ padding: '14px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                Sincronizando y generando enlace seguro...
              </div>
            )}

            {error && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: 'rgba(255, 59, 48, 0.12)',
                  color: 'var(--accent-red)',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                }}
              >
                {error}
              </div>
            )}

            {shareUrl && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="premium-input"
                  style={{ fontSize: '0.85rem', fontFamily: 'monospace' }}
                />
                <button
                  type="button"
                  className="premium-button"
                  onClick={handleCopy}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                >
                  {copied ? <Check size={18} /> : <Copy size={18} />}
                  <span>{copied ? 'Enlace copiado' : 'Copiar enlace'}</span>
                </button>
              </div>
            )}
          </div>
        </motion.section>
      </motion.div>
    </AnimatePresence>,
    document.body
  );
}

interface SharedListPreviewModalProps {
  token: string | null;
  onClose: () => void;
  onImported: (newListId: string) => void;
}

interface SharedPayload {
  list: CustomList;
  tasks: TaskItem[];
  sections: ListSection[];
}

export function SharedListPreviewModal({ token: shareToken, onClose, onImported }: SharedListPreviewModalProps) {
  const authToken = useAppStore((state) => state.token);
  const [payload, setPayload] = useState<SharedPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!shareToken || !authToken) return;
    let cancelled = false;

    const loadSharedList = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${API_BASE}/api/share/${encodeURIComponent(shareToken)}`, {
          headers: {
            'Authorization': `Bearer ${authToken}`,
          },
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudo cargar la lista compartida');
        }
        if (!cancelled) {
          setPayload({
            list: data.list,
            tasks: Array.isArray(data.tasks) ? data.tasks : [],
            sections: Array.isArray(data.sections) ? data.sections : [],
          });
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error cargando lista compartida');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadSharedList();
    return () => {
      cancelled = true;
    };
  }, [shareToken, authToken]);

  if (!shareToken) return null;

  const handleImport = () => {
    if (!payload) return;
    const nowStr = new Date().toISOString();
    const newListId = crypto.randomUUID();

    const clonedList: CustomList = {
      ...payload.list,
      id: newListId,
      parentId: undefined,
      isPinned: false,
      deleted_at: undefined,
      updated_at: nowStr,
      _is_dirty: true,
    };

    const sectionIdMap = new Map<string, string>();
    payload.sections.forEach((sec) => {
      sectionIdMap.set(sec.id, crypto.randomUUID());
    });

    const clonedSections: ListSection[] = payload.sections.map((sec) => ({
      ...sec,
      id: sectionIdMap.get(sec.id)!,
      listId: newListId,
      parentId: sec.parentId ? sectionIdMap.get(sec.parentId) : undefined,
      deleted_at: undefined,
      updated_at: nowStr,
      _is_dirty: true,
    }));

    const taskIdMap = new Map<string, string>();
    payload.tasks.forEach((t) => {
      taskIdMap.set(t.id, crypto.randomUUID());
    });

    const clonedTasks: Record<string, TaskItem> = {};
    payload.tasks.forEach((t) => {
      const newId = taskIdMap.get(t.id)!;
      clonedTasks[newId] = {
        ...t,
        id: newId,
        categoryId: newListId,
        sectionId: t.sectionId ? sectionIdMap.get(t.sectionId) : undefined,
        parentId: t.parentId ? taskIdMap.get(t.parentId) : undefined,
        status: 'pending',
        completed_at: undefined,
        completedAlerts: [],
        completionHistory: [],
        deleted_at: undefined,
        created_at: nowStr,
        updated_at: nowStr,
        version: 1,
        _is_dirty: true,
      };
    });

    useAppStore.setState((state) => ({
      lists: [...state.lists, clonedList],
      listSections: [...(state.listSections || []), ...clonedSections],
      tasks: { ...state.tasks, ...clonedTasks },
    }));

    window.dispatchEvent(
      new CustomEvent('show-toast', {
        detail: `Lista "${clonedList.name}" importada con ${payload.tasks.length} tareas`,
      })
    );
    onImported(newListId);
  };

  return createPortal(
    <AnimatePresence>
      <motion.div
        className="premium-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      >
        <motion.section
          className="premium-sheet"
          role="dialog"
          aria-modal="true"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.97 }}
          onClick={(e) => e.stopPropagation()}
        >
          <button className="premium-sheet-close" onClick={onClose} aria-label="Cerrar">
            <X size={20} />
          </button>

          {loading && (
            <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-secondary)' }}>
              Cargando lista compartida...
            </div>
          )}

          {error && (
            <div style={{ marginTop: 12 }}>
              <h2 style={{ marginBottom: 8 }}>Enlace no disponible</h2>
              <p style={{ color: 'var(--accent-red)', fontSize: '0.92rem' }}>{error}</p>
            </div>
          )}

          {payload && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    background: payload.list.color || 'var(--accent-primary)',
                    flexShrink: 0,
                  }}
                />
                <span className="premium-eyebrow" style={{ margin: 0 }}>
                  Lista compartida
                </span>
              </div>

              <div className="premium-sheet-copy">
                <h2>{payload.list.name}</h2>
                <p>
                  Contiene <strong>{payload.tasks.length}</strong> recordatorios
                  {payload.sections.length > 0 ? ` y ${payload.sections.length} secciones` : ''}.
                </p>
              </div>

              {payload.tasks.length > 0 && (
                <div
                  style={{
                    marginTop: 16,
                    padding: 12,
                    borderRadius: 12,
                    background: 'var(--bg-hover)',
                    maxHeight: 180,
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  {payload.tasks.slice(0, 6).map((t) => (
                    <div
                      key={t.id}
                      style={{
                        fontSize: '0.86rem',
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      • {t.title}
                    </div>
                  ))}
                  {payload.tasks.length > 6 && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
                      + {payload.tasks.length - 6} más...
                    </div>
                  )}
                </div>
              )}

              <div className="premium-sheet-actions">
                <button type="button" className="premium-button secondary" onClick={onClose}>
                  Cerrar
                </button>
                <button
                  type="button"
                  className="premium-button"
                  onClick={handleImport}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                >
                  <Download size={16} /> Importar
                </button>
              </div>
            </>
          )}
        </motion.section>
      </motion.div>
    </AnimatePresence>,
    document.body
  );
}
