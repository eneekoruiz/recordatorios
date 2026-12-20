import type { ListDomainModule } from './types';

export const genericModule: ListDomainModule = {
  id: 'generic',
  label: 'Lista estándar',
  accentColor: '#007aff',
  defaultSortMode: 'manual',
  viewModes: [{ id: 'sections', label: 'Por secciones' }],
  capabilities: {
    customSections: false,
    exerciseQuickSwap: false,
    emergencyPlan: true,
    groceryAutoClassify: false,
    supportsDuration: true,
    supportsSequenceMode: true,
  },

  matches() {
    return true;
  },
};
