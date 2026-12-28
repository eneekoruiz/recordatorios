import { Copy, Printer } from 'lucide-react';
import { exportReportToPdf } from '../../../utils/pdfExport';
import { renderInlineMarkdown, stripInlineMarkdown } from '../../../utils/inlineMarkdown';
import { FormSheet } from '../../ui/FormSheet';
import { FormGroup, LinkRow } from '../../ui/FormRows';

interface MonthlySummaryModalProps {
  modal: { title: string; text: string; loading: boolean };
  onClose: () => void;
}

/** «Diciembre»: lo apuntado en «Qué he hecho», contado en dos párrafos que se pueden copiar o imprimir. */
export function MonthlySummaryModal({ modal, onClose }: MonthlySummaryModalProps) {
  const copy = async () => {
    await navigator.clipboard?.writeText(stripInlineMarkdown(modal.text));
    window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Resumen copiado' }));
  };
  return (
    <FormSheet title={modal.title} onClose={onClose} onConfirm={onClose} confirmLabel="Listo" cancelLabel={null} testId="monthly-summary-modal">
      <div className="form-group is-padded month-story" aria-busy={modal.loading || undefined}>
        {modal.loading
          ? <p className="month-story-wait">Repasando el mes…</p>
          : <div data-testid="monthly-summary-content">{modal.text.split(/\n{2,}/).map((paragraph) => <p key={paragraph}>{renderInlineMarkdown(paragraph)}</p>)}</div>}
      </div>
      <FormGroup>
        <LinkRow title="Copiar" icon={<Copy />} iconColor="var(--accent)" onClick={() => void copy()} />
        <LinkRow title="Imprimir o guardar en PDF" icon={<Printer />} iconColor="var(--accent)" onClick={() => exportReportToPdf({ title: modal.title, subtitle: 'Resumen del mes', rawText: stripInlineMarkdown(modal.text) })} />
      </FormGroup>
    </FormSheet>
  );
}
