import { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, SlidersHorizontal, ArrowUp } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { parseNaturalLanguage } from '../../utils/nlp';
import { SoundService } from '../../services/SoundService';
import { isSystemPreferenceList } from '../../utils/dateUtils';

interface QuickAddBarProps {
  currentView: string;
  onExpandDrawer: () => void;
}

export function QuickAddBar({ currentView, onExpandDrawer }: QuickAddBarProps) {
  const [text, setText] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const addTask = useAppStore((state) => state.addTask);
  const lists = useAppStore((state) => state.lists);
  const cycles = useAppStore((state) => state.cycles);

  const visibleLists = useMemo(
    () => (lists || []).filter((l) => !l.deleted_at && !isSystemPreferenceList(l.id) && !l.isFolder),
    [lists]
  );
  const activeCycles = useMemo(() => (cycles || []).filter((c) => !c.deleted_at), [cycles]);

  useEffect(() => {
    const handlePrefill = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (typeof detail === 'string') {
        setText(detail);
        window.setTimeout(() => inputRef.current?.focus(), 30);
      }
    };
    window.addEventListener('prefill-quick-add', handlePrefill);
    return () => window.removeEventListener('prefill-quick-add', handlePrefill);
  }, []);

  const nlp = parseNaturalLanguage(text);

  const resolveListId = (categoryHint?: string): string => {
    if (currentView.startsWith('list_')) {
      return currentView.replace('list_', '');
    }
    if (categoryHint) {
      const normalized = categoryHint.replace(/_/g, ' ').toLowerCase();
      const matchingList = visibleLists.find(
        (l) =>
          l.name.toLowerCase() === normalized ||
          l.name.toLowerCase().replace(/\s+/g, '_') === categoryHint.toLowerCase() ||
          l.id.toLowerCase() === categoryHint.toLowerCase()
      );
      if (matchingList) return matchingList.id;
    }
    return 'inbox';
  };

  const resolveCycleId = (rawText: string, nlpCycleId?: string): string | undefined => {
    if (currentView.startsWith('cycle_')) {
      return currentView;
    }
    if (nlpCycleId) return nlpCycleId;
    const tagMatch = rawText.match(/#([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ-]+)/);
    if (tagMatch) {
      const query = tagMatch[1].replace(/_/g, ' ').toLowerCase();
      const match = activeCycles.find((c) => c.name.toLowerCase() === query);
      if (match) return match.id;
    }
    return undefined;
  };

  // Inline @list / #cycle autocomplete suggestions
  const autocomplete = useMemo(() => {
    const atMatch = text.match(/(?:^|\s)@([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ-]*)$/);
    if (atMatch) {
      const q = atMatch[1].toLowerCase();
      const items = visibleLists
        .filter((l) => l.name.toLowerCase().includes(q))
        .slice(0, 5)
        .map((l) => ({
          key: `list_${l.id}`,
          label: l.name,
          color: l.color,
          token: `@${l.name.replace(/\s+/g, '_')}`,
          replaceTarget: `@${atMatch[1]}`,
        }));
      return { kind: 'list' as const, items };
    }

    const hashMatch = text.match(/(?:^|\s)#([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ-]*)$/);
    if (hashMatch) {
      const q = hashMatch[1].toLowerCase();
      const items = activeCycles
        .filter((c) => c.name.toLowerCase().includes(q))
        .slice(0, 5)
        .map((c) => ({
          key: `cycle_${c.id}`,
          label: c.name,
          color: 'var(--accent-orange)',
          token: `#${c.name.replace(/\s+/g, '_')}`,
          replaceTarget: `#${hashMatch[1]}`,
        }));
      return { kind: 'cycle' as const, items };
    }

    return null;
  }, [text, visibleLists, activeCycles]);

  const applyAutocomplete = (replaceTarget: string, token: string) => {
    const idx = text.lastIndexOf(replaceTarget);
    if (idx === -1) return;
    const next = `${text.slice(0, idx)}${token} `;
    setText(next);
    inputRef.current?.focus();
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTitle = nlp.cleanTitle || text.trim();
    if (!cleanTitle) return;

    const targetCategory = resolveListId(nlp.suggestedCategory);
    const targetCycleId = resolveCycleId(text, nlp.suggestedCycleId);

    let targetDueDate: string | undefined = undefined;
    if (currentView === 'smart_today') {
      targetDueDate = new Date().toISOString();
    } else if (nlp.suggestedDueDate) {
      targetDueDate = nlp.suggestedDueDate.toISOString();
    }

    const alerts = nlp.times.map((t, idx) => ({
      id: `alert_${Date.now()}_${idx}_${t}`,
      type: 'at_time' as const,
      time: t,
    }));

    addTask({
      id: crypto.randomUUID(),
      title: cleanTitle,
      categoryId: targetCategory,
      cycle_id: targetCycleId,
      dueDate: targetDueDate,
      priority: nlp.suggestedPriority || 'none',
      alerts: alerts.length > 0 ? alerts : undefined,
      status: 'pending',
      created_at: new Date().toISOString(),
    });

    SoundService.playPop();
    setText('');
    inputRef.current?.blur();
  };

  const hasChips =
    nlp.times.length > 0 ||
    Boolean(nlp.suggestedDueDate) ||
    Boolean(nlp.suggestedCycleId) ||
    Boolean(nlp.suggestedPriority) ||
    Boolean(nlp.suggestedCategory);

  return (
    <div
      style={{
        position: 'sticky',
        bottom: 0,
        left: 0,
        right: 0,
        padding: '12px 16px',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
        background: 'linear-gradient(to top, var(--bg-elevated) 70%, transparent)',
        zIndex: 50,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '720px',
          position: 'relative',
          background: 'var(--bg-surface-glass)',
          backdropFilter: 'blur(24px) saturate(180%)',
          WebkitBackdropFilter: 'blur(24px) saturate(180%)',
          border: isFocused ? '1.5px solid var(--accent-primary)' : '1px solid var(--border-color)',
          borderRadius: 20,
          boxShadow: isFocused
            ? '0 8px 30px var(--accent-glow), 0 2px 10px rgba(0,0,0,0.06)'
            : '0 4px 20px rgba(0,0,0,0.06)',
          padding: '8px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: hasChips ? 8 : 0,
          transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
          boxSizing: 'border-box',
        }}
      >
        {/* Inline @list / #cycle Autocomplete Popover */}
        <AnimatePresence>
          {isFocused && autocomplete && autocomplete.items.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              style={{
                position: 'absolute',
                left: 8,
                bottom: 'calc(100% + 8px)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 14,
                boxShadow: '0 12px 32px rgba(0,0,0,0.22)',
                padding: 6,
                display: 'flex',
                gap: 6,
                flexWrap: 'wrap',
                maxWidth: '100%',
                zIndex: 100,
              }}
            >
              {autocomplete.items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyAutocomplete(item.replaceTarget, item.token);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 10px',
                    borderRadius: 10,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-hover)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: item.color }} />
                  {item.label}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* NLP Interactive Chips Row */}
        <AnimatePresence>
          {hasChips && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              style={{ display: 'flex', gap: 6, flexWrap: 'wrap', overflow: 'hidden' }}
            >
              {nlp.suggestedDueDate && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'var(--accent-glow)',
                    color: 'var(--accent-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  📅 {nlp.suggestedDueDate.toLocaleDateString()}
                </span>
              )}
              {nlp.times.map((t) => (
                <span
                  key={t}
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'var(--accent-glow)',
                    color: 'var(--accent-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  ⏰ {t}
                </span>
              ))}
              {nlp.suggestedPriority && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(255, 59, 48, 0.15)',
                    color: 'var(--accent-red)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  🚨 Prioridad {nlp.suggestedPriority}
                </span>
              )}
              {nlp.suggestedCategory && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(52, 199, 89, 0.15)',
                    color: 'var(--accent-green)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  📁 @{nlp.suggestedCategory}
                </span>
              )}
              {nlp.suggestedCycleId && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(255, 149, 0, 0.15)',
                    color: 'var(--accent-orange)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  🔄 Ciclo
                </span>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Input Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
          <div
            style={{
              color: isFocused ? 'var(--accent-primary)' : 'var(--text-tertiary)',
              display: 'flex',
              alignItems: 'center',
              transition: 'color 0.2s',
            }}
          >
            <Sparkles size={18} />
          </div>

          <input
            ref={inputRef}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text');
              if (pasted.includes('\n')) {
                e.preventDefault();
                const lines = pasted
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean);
                if (lines.length > 0) {
                  setText(lines[0]);
                  lines.slice(1).forEach((line, idx) => {
                    const extracted = parseNaturalLanguage(line);
                    const alerts = extracted.times.map((t, aIdx) => ({
                      id: `alert_${Date.now()}_${idx}_${aIdx}_${t}`,
                      type: 'at_time' as const,
                      time: t,
                    }));
                    addTask({
                      id: crypto.randomUUID(),
                      title: extracted.cleanTitle || line,
                      categoryId: resolveListId(extracted.suggestedCategory),
                      cycle_id: resolveCycleId(line, extracted.suggestedCycleId),
                      type: 'task',
                      status: 'pending',
                      priority: extracted.suggestedPriority || 'none',
                      dueDate:
                        currentView === 'smart_today'
                          ? new Date().toISOString()
                          : extracted.suggestedDueDate?.toISOString(),
                      alerts: alerts.length > 0 ? alerts : undefined,
                      created_at: new Date().toISOString(),
                    });
                  });
                }
              }
            }}
            placeholder="Añadir rápido: 'Comprar pan mañana a las 18:00 !alta @Compras'..."
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              outline: 'none',
              fontSize: '0.95rem',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-sans)',
              padding: '4px 0',
            }}
          />

          <button
            type="button"
            onClick={onExpandDrawer}
            title="Opciones detalladas"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-tertiary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 6,
              borderRadius: 8,
              transition: 'all 0.15s ease',
            }}
          >
            <SlidersHorizontal size={17} />
          </button>

          <button
            type="submit"
            disabled={!text.trim()}
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              background: text.trim() ? 'var(--accent-primary)' : 'var(--border-color)',
              color: 'white',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: text.trim() ? 'pointer' : 'default',
              transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
              transform: text.trim() ? 'scale(1)' : 'scale(0.9)',
              opacity: text.trim() ? 1 : 0.4,
            }}
          >
            <ArrowUp size={16} strokeWidth={2.5} />
          </button>
        </form>
      </div>
    </div>
  );
}
