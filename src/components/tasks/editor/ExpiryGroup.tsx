import type { TaskForm } from '../../../utils/taskForm';
import { Chips, ChipsRow, FormGroup, SwitchRow, TextRow } from '../../ui/FormRows';

const KINDS = [{ value: 'card', label: 'Tarjeta o documento' }, { value: 'subscription', label: 'Suscripción' }, { value: 'other', label: 'Otra cosa' }] as const;
const ISSUERS = ['VISA', 'Mastercard', 'DNI', 'Pasaporte', 'Carnet', 'Revolut'];
const ISSUER = new RegExp(`^(${ISSUERS.join('|')})\\s*`, 'i');

export function ExpiryGroup({ form, set }: { form: TaskForm; set: (patch: Partial<TaskForm>) => void }) {
  return (
    <FormGroup title="Caducidad">
      <ChipsRow id="campo-expiration" title="¿Qué caduca?" options={KINDS} value={form.expirationType} onChange={(expirationType) => set({ expirationType })} />
      {form.expirationType === 'card' && (
        <>
          <TextRow title="Cuál" value={form.issuerMask} placeholder="VISA 4821" onChange={(issuerMask) => set({ issuerMask })} />
          <div className="form-row is-stack is-detail">
            <Chips label="Cuál" options={ISSUERS.map((i) => ({ value: i, label: i }))} selected={[ISSUERS.find((i) => form.issuerMask.toLowerCase().startsWith(i.toLowerCase()))]} onToggle={(issuer, on) => set({ issuerMask: `${on ? `${issuer} ` : ''}${form.issuerMask.replace(ISSUER, '')}`.trim() })} />
          </div>
        </>
      )}
      {form.expirationType === 'subscription' && (
        <>
          <SwitchRow title="Se renueva sola" checked={form.autoRollover} onChange={(autoRollover) => set({ autoRollover })} />
          <ChipsRow title="Se paga" options={[{ value: 'monthly', label: 'Cada mes' }, { value: 'yearly', label: 'Cada año' }]} value={form.subscriptionPeriod} onChange={(period) => set({ subscriptionPeriod: period ?? form.subscriptionPeriod })} />
          <TextRow title="Para darse de baja" type="url" inputMode="url" value={form.managementUrl} placeholder="Enlace a tu cuenta" onChange={(managementUrl) => set({ managementUrl })} />
        </>
      )}
    </FormGroup>
  );
}
