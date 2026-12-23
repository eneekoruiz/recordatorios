import { Check, Plus } from 'lucide-react';
import { getListIcon } from '../../constants/icons';
import { LIST_TEMPLATES, type ListTemplate } from '../../data/listTemplates';

/** Plantillas de lista. Con `selected` se marcan varias (bienvenida); sin él, al tocar una se crea. */
export function TemplateGrid({ selected, owned, onPick }: {
  selected?: string[];
  owned?: string[];
  onPick: (template: ListTemplate) => void;
}) {
  return (
    <ul className="template-grid">
      {LIST_TEMPLATES.map((template) => {
        const Icon = getListIcon(template.icon);
        const isOn = Boolean(selected?.includes(template.id));
        const isOwned = Boolean(template.single && owned?.includes(template.id));
        return (
          <li key={template.id}>
            <button
              type="button" className="template-tile" data-testid={`template-${template.id}`}
              style={{ ['--tile' as string]: template.color }}
              aria-pressed={selected ? isOn : undefined} disabled={isOwned} onClick={() => onPick(template)}
            >
              <span className="template-icon"><Icon size={20} strokeWidth={2.2} /></span>
              <span className="template-text">
                <strong>{template.name}</strong>
                <span>{isOwned ? 'Ya la tienes' : template.about}</span>
              </span>
              <span className="template-mark" aria-hidden="true">{(isOn || isOwned) ? <Check size={14} strokeWidth={3} /> : !selected && <Plus size={15} strokeWidth={2.6} />}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
