import type { CustomCycle, CustomExercise, CustomList, ListSection, TaskItem, TaskSortMode } from '../../models/Task';

export type ListDomainId = 'limpieza' | 'gimnasio' | 'compras' | 'generic';

export interface ListViewModeOption<T extends string = string> {
  id: T;
  label: string;
}

export interface SpecialSectionSpec {
  key: string;
  label: string;
  icon: string;
  color: string;
  order: number;
  description?: string;
}

export interface SpecialSectionGroup {
  spec: SpecialSectionSpec;
  tasks: TaskItem[];
}

export interface ListDomainCapabilities {
  customSections: boolean;
  exerciseQuickSwap: boolean;
  emergencyPlan: boolean;
  groceryAutoClassify: boolean;
  supportsDuration: boolean;
  supportsSequenceMode: boolean;
}

export interface ListDomainContext {
  lists?: CustomList[];
  listSections?: ListSection[];
  cycles?: CustomCycle[];
  customExercises?: CustomExercise[];
  referenceDate?: Date;
}

/**
 * Contrato común (patrón Strategy) para cada módulo de lista especializado.
 * Permite que Limpieza, Gimnasio, Compra y futuras listas funcionen como
 * "mundos independientes" compartiendo un registro y ciclo de render unificado.
 */
export interface ListDomainModule {
  readonly id: ListDomainId;
  readonly label: string;
  readonly accentColor: string;
  readonly defaultSortMode: TaskSortMode;
  readonly viewModes: readonly ListViewModeOption[];
  readonly capabilities: ListDomainCapabilities;

  matches(listIdOrView?: string, list?: CustomList | null): boolean;
  getSpecialSections?(context?: ListDomainContext): SpecialSectionSpec[];
  groupTasksForSpecialMode?(tasks: TaskItem[], context?: ListDomainContext): SpecialSectionGroup[];
  classifyTaskSection?(task: TaskItem, context?: ListDomainContext): string;
}
