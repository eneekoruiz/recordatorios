import { useRef, useState } from 'react';
import { ArrowUpDown, Calendar, Clipboard, Database, FileUp, Loader2, Printer, Sparkles, Table } from 'lucide-react';
import { ServicePage } from '../ui/ServicePage';
import { FormGroup, LinkRow, SelectRow, SwitchRow } from '../ui/FormRows';
import { useAppStore, sanitizeTaskHierarchy, sanitizeSectionHierarchy } from '../../store/useAppStore';
import { detectFormatAndParse } from '../../utils/importerParser';
import { validateJsonImport } from '../../utils/importValidation';
import type { ParseResult } from '../../utils/importerParser';
import { extractTextFromPdf } from '../../utils/pdfExtractor';
import { downloadIcsFile } from '../../utils/icsExporter';
import { exportReportToPdf } from '../../utils/pdfExport';
import { plural } from '../../utils/format';
import { useNavigation } from '../../hooks/useNavigation';
import { CloudBackupsCard } from './CloudBackupsCard';
import { CloudUsageCard } from './CloudUsageCard';
import { notify } from '../ui/confirmDialog';

interface UniversalImporterProps {
  onBack?: () => void;
}

export function UniversalImporter({ onBack }: UniversalImporterProps) {
  const { exportData, cycles, lists, tasks } = useAppStore();
  const { pop, reset } = useNavigation();
  const fileInput = useRef<HTMLInputElement>(null);
  const [inputText, setInputText] = useState('');
  const [preview, setPreview] = useState<ParseResult | null>(null);
  const [targetListId, setTargetListId] = useState<string>(lists[0]?.id || 'inbox');
  /** Todo a la lista elegida, aunque el archivo traiga otras. */
  const [forceAllToList, setForceAllToList] = useState(true);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const handleExport = () => {
    const data = exportData();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recordatorios_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Copia descargada' }));
  };

  const handleExportCsv = () => {
    const taskList = Object.values(tasks);
    const headers = ['Título', 'Lista', 'Estado', 'Fecha', 'Prioridad', 'Coste (€)', 'Duración (seg)', 'Notas'];
    const rows = taskList.map(t => {
      const listName = lists.find(l => l.id === t.categoryId)?.name || 'Bandeja de entrada';
      const escapeCsv = (val: string) => `"${(val || '').replace(/"/g, '""')}"`;
      return [
        escapeCsv(t.title),
        escapeCsv(listName),
        t.status === 'completed' ? 'Completado' : 'Pendiente',
        t.dueDate ? t.dueDate.split('T')[0] : '',
        t.priority || 'none',
        t.price !== undefined ? t.price.toString() : '',
        t.duration !== undefined ? t.duration.toString() : '',
        escapeCsv(t.description || '')
      ].join(',');
    });
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recordatorios_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Hoja de cálculo descargada' }));
  };

  const handleExportPdfReport = () => {
    const taskList = Object.values(tasks);
    const total = taskList.length;
    const completed = taskList.filter(t => t.status === 'completed').length;
    const pending = total - completed;
    const totalCost = taskList.reduce((acc, t) => acc + (t.price || 0), 0);

    exportReportToPdf({
      title: 'Mis recordatorios',
      subtitle: plural(total, 'recordatorio'),
      stats: [
        { label: 'Total', value: total },
        { label: 'Completados', value: completed },
        { label: 'Pendientes', value: pending },
        ...(totalCost > 0 ? [{ label: 'Presupuesto', value: `${totalCost.toFixed(2)} €` }] : [])
      ],
      items: taskList.map(t => ({
        title: t.title,
        category: lists.find(l => l.id === t.categoryId)?.name || 'Bandeja de entrada',
        status: t.status,
        dueDate: t.dueDate ? new Date(t.dueDate).toLocaleDateString('es-ES') : undefined,
        price: t.price,
        duration: t.duration,
        notes: t.description
      }))
    });
  };

  const handleExportIcs = () => {
    const taskList = Object.values(tasks);
    downloadIcsFile(taskList, 'recordatorios.ics', 'Mis Recordatorios');
    window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Calendario descargado' }));
  };

  const handleProcessText = () => {
    if (!inputText.trim()) return;
    try {
      const result = detectFormatAndParse(inputText, { cycles });
      setPreview(result);
    } catch (e: any) {
      notify(e.message || 'No se ha podido leer eso.');
    }
  };

  const processFile = async (file: File) => {
    setIsExtracting(true);
    try {
      let text = '';
      if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        text = await extractTextFromPdf(file);
      } else {
        text = await file.text();
      }

      if (!text.trim()) {
        notify('Ese archivo no trae texto que se pueda leer.');
        return;
      }

      setInputText(text);
      const result = detectFormatAndParse(text, { cycles });
      setPreview(result);
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: `«${file.name}»: ${plural(result.tasks.length, 'recordatorio')}`
      }));
    } catch (err: any) {
      console.error(err);
      notify(err.message || 'No se ha podido leer el archivo.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
    e.target.value = ''; // para poder volver a elegir el mismo
  };

  const handlePasteClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        notify('El portapapeles no está disponible.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        notify('El portapapeles está vacío.');
        return;
      }
      setInputText(text);
      const result = detectFormatAndParse(text, { cycles });
      setPreview(result);
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: `Pegado: ${plural(result.tasks.length, 'recordatorio')}`
      }));
    } catch (err: any) {
      notify('No se pudo leer el portapapeles: ' + (err?.message || ''));
    }
  };

  const handleConfirmImport = () => {
    if (!preview) return;
    let validated: ParseResult;
    try { validated = validateJsonImport(preview); }
    catch (error) { notify(error instanceof Error ? error.message : 'Datos de importación inválidos.'); return; }
    const now = new Date().toISOString();

    useAppStore.setState((state) => {
      // 1. Merge de listas: conservar existentes e incorporar las nuevas del preview
      const listsMap = new Map<string, any>(state.lists.map(l => [l.id, l]));
      if (validated.lists.length > 0) {
        validated.lists.forEach(l => {
          if (!listsMap.has(l.id)) {
            listsMap.set(l.id, { ...l, updated_at: now, _is_dirty: true });
          }
        });
      }
      const finalLists = Array.from(listsMap.values());

      // 2. Merge de secciones: conservar existentes e incorporar las del preview
      const sectionsMap = new Map<string, any>((state.listSections || []).map(s => [s.id, s]));
      if (validated.listSections && validated.listSections.length > 0) {
        validated.listSections.forEach(s => {
          if (!sectionsMap.has(s.id)) {
            sectionsMap.set(s.id, { ...s, updated_at: now, _is_dirty: true });
          }
        });
      }
      const finalSections = sanitizeSectionHierarchy(Array.from(sectionsMap.values()));

      // 3. Deduplicar ciclos por identificador
      const cyclesMap = new Map<string, any>((state.cycles || []).map(c => [c.id, c]));
      if (validated.cycles.length > 0) {
        validated.cycles.forEach(c => {
          if (!cyclesMap.has(c.id)) {
            cyclesMap.set(c.id, { ...c, updated_at: now, _is_dirty: true });
          }
        });
      }
      const finalCycles = Array.from(cyclesMap.values());

      const destinationListId = targetListId || finalLists[0]?.id || 'inbox';
      const updatedTasks = { ...state.tasks };
      let importedCount = 0;

      // 4. Validar relaciones y marcar _is_dirty en cada tarea importada
      validated.tasks.forEach(t => {
        const rawCatId = t.categoryId || (t as any).listId;
        const shouldRouteToTarget = forceAllToList || targetListId !== 'inbox' || !rawCatId || rawCatId === 'inbox' || !finalLists.some(l => l.id === rawCatId);
        const resolvedCategoryId = shouldRouteToTarget ? destinationListId : (rawCatId || destinationListId);

        // Validar que sectionId pertenezca a la lista de destino
        const isSectionValid = t.sectionId && finalSections.some(s => s.id === t.sectionId && s.listId === resolvedCategoryId && !s.deleted_at);

        const taskToImport = {
          ...t,
          categoryId: resolvedCategoryId,
          sectionId: isSectionValid ? t.sectionId : undefined,
          cycle_id: finalCycles.some(c => c.id === t.cycle_id && !c.deleted_at) ? t.cycle_id : undefined,
          updated_at: now,
          _is_dirty: true,
          version: Math.max(t.version || 0, state.tasks[t.id]?.version || 0) + 1
        };

        updatedTasks[taskToImport.id] = taskToImport;
        importedCount++;
      });

      const destinationName = finalLists.find(l => l.id === destinationListId)?.name || (destinationListId === 'inbox' ? 'Bandeja de entrada' : 'Lista seleccionada');
      window.dispatchEvent(new CustomEvent('show-toast', { detail: `${plural(importedCount, 'recordatorio')} en «${destinationName}»` }));

      return {
        tasks: sanitizeTaskHierarchy(updatedTasks),
        cycles: finalCycles,
        lists: finalLists,
        listSections: finalSections,
      };
    });

    window.dispatchEvent(new CustomEvent('trigger-sync'));

    pop();
  };

  const found: [string, number][] = preview ? [
    ['Recordatorios', preview.tasks.length],
    ['Listas nuevas', preview.lists?.length ?? 0],
    ['Secciones', preview.listSections?.length ?? 0],
    ['Frecuencias', preview.cycles.length],
  ] : [];

  return (
    <ServicePage title="Importar y exportar" icon={ArrowUpDown} tint="#0a84ff" onBack={onBack ?? (() => reset('HOME'))}>
      {preview ? (
        <FormGroup title="Esto es lo que trae">
          {found.filter(([, count], i) => count > 0 || i === 0).map(([label, count]) => (
            <div key={label} className="form-row">
              <span className="form-row-text"><span className="form-row-title">{label}</span></span>
              <span className="form-row-value">{count}</span>
            </div>
          ))}
          <div className="form-row import-actions">
            <button type="button" className="form-chip" onClick={() => setPreview(null)}>Cancelar</button>
            <button type="button" className="form-chip is-main" onClick={handleConfirmImport}>Importar</button>
          </div>
        </FormGroup>
      ) : (
        <FormGroup title="Importar" note="Vale una copia de esta app, una hoja de cálculo, un PDF o una lista escrita tal cual. Antes de guardar nada ves lo que trae.">
          <div
            className="import-drop" data-over={isDragging || undefined}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => { e.preventDefault(); setIsDragging(false); const file = e.dataTransfer.files?.[0]; if (file) void processFile(file); }}
          >
            <textarea
              className="form-input" aria-label="Datos para importar" rows={5} value={inputText}
              placeholder={'Leche y pan\nLlamar al dentista el martes\nPagar la luz, 45 €'} onChange={(e) => setInputText(e.target.value)}
            />
            {(isExtracting || isDragging) && (
              <p className="import-over" role="status">{isExtracting ? <><Loader2 size={20} className="animate-spin" aria-hidden="true" /> Leyendo el archivo…</> : 'Suéltalo aquí'}</p>
            )}
          </div>
          <div className="form-row import-actions">
            <button type="button" className="form-chip" onClick={() => fileInput.current?.click()}><FileUp size={16} aria-hidden="true" /> Archivo</button>
            <button type="button" className="form-chip" onClick={() => void handlePasteClipboard()}><Clipboard size={16} aria-hidden="true" /> Pegar</button>
            <button type="button" className="form-chip is-main" disabled={!inputText.trim() || isExtracting} onClick={handleProcessText}>Revisar</button>
            <input ref={fileInput} type="file" hidden accept=".pdf,.csv,.json,.txt,.md" onChange={handleFileUpload} />
          </div>
          <SelectRow title="Guardar en" value={targetListId} onChange={setTargetListId} options={[...lists.filter((l) => l.id !== 'inbox').map((l) => ({ value: l.id, label: l.name })), { value: 'inbox', label: 'Bandeja de entrada' }]} />
          <SwitchRow title="Todo en esa lista" sub="Aunque el archivo traiga otras" checked={forceAllToList} onChange={setForceAllToList} />
          <LinkRow icon={<Sparkles />} title="Contárselo al asistente" sub="Lo ordena en listas, con fechas y precios" onClick={() => window.dispatchEvent(new CustomEvent('open-ai-assistant'))} />
        </FormGroup>
      )}

      <CloudBackupsCard />
      <CloudUsageCard />

      <FormGroup title="Exportar" note={`Se exporta lo que hay ahora: ${plural(Object.keys(tasks).length, 'recordatorio')}.`}>
        <LinkRow icon={<Calendar />} title="Calendario" sub="Archivo .ics para Apple, Google u Outlook" onClick={handleExportIcs} />
        <LinkRow icon={<Printer />} title="Imprimir o guardar en PDF" onClick={handleExportPdfReport} />
        <LinkRow icon={<Table />} title="Hoja de cálculo" sub="Archivo .csv para Excel o Numbers" onClick={handleExportCsv} />
        <LinkRow icon={<Database />} title="Copia completa" sub="Archivo .json que se puede volver a importar aquí" onClick={handleExport} />
      </FormGroup>
    </ServicePage>
  );
}
