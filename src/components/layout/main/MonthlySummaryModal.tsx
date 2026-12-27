import type React from 'react';
import { FormSheet } from '../../ui/FormSheet';
import { Sparkles, Printer, Copy } from 'lucide-react';
import { exportReportToPdf } from '../../../utils/pdfExport';
import { renderInlineMarkdown, stripInlineMarkdown } from '../../../utils/inlineMarkdown';

interface MonthlySummaryModalProps {
  modal: { open: boolean; title: string; text: string; loading: boolean };
  onClose: () => void;
}

export const MonthlySummaryModal: React.FC<MonthlySummaryModalProps> = ({
  modal,
  onClose
}) => {
  if (!modal.open) return null;

  const copy = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(stripInlineMarkdown(modal.text));
      window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Resumen copiado' }));
    }
  };

  return (
    <FormSheet title={modal.title} onClose={onClose} onConfirm={onClose} confirmLabel="Listo" cancelLabel={null} testId="monthly-summary-modal">
      {modal.loading ? (
        <div className="form-group is-padded" style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--ink-2)', fontSize: '0.92rem' }}>
          <Sparkles size={22} className="animate-spin" style={{ margin: '0 auto 12px', color: '#ff9500' }} />
          <div>Preparando el resumen del mes…</div>
        </div>
      ) : (
        <div
          data-testid="monthly-summary-content"
          className="form-group is-padded"
          style={{ fontSize: '0.95rem', lineHeight: 1.6, whiteSpace: 'pre-wrap', color: 'var(--ink)' }}
        >
          {renderInlineMarkdown(modal.text)}
        </div>
      )}

      {!modal.loading && (
        <div className="form-group">
          <button type="button" className="form-row" onClick={copy}>
            <span className="form-row-icon" style={{ color: '#ff9500' }}><Copy size={20} /></span>
            <span className="form-row-text"><span className="form-row-title">Copiar</span></span>
          </button>
          <button
            type="button"
            className="form-row"
            onClick={() => exportReportToPdf({ title: modal.title, subtitle: 'Resumen del mes', rawText: stripInlineMarkdown(modal.text) })}
          >
            <span className="form-row-icon"><Printer size={20} /></span>
            <span className="form-row-text"><span className="form-row-title">Imprimir o guardar PDF</span></span>
          </button>
        </div>
      )}
    </FormSheet>
  );
};
