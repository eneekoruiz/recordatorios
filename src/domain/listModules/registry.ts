import type { CustomList } from '../../models/Task';
import { comprasModule } from './comprasModule';
import { genericModule } from './genericModule';
import { gimnasioModule } from './gimnasioModule';
import { limpiezaModule } from './limpiezaModule';
import type { ListDomainId, ListDomainModule } from './types';

/**
 * Registro extensible (Strategy + Factory/Registry) para tipos de listas.
 * Añadir una nueva lista especializada en el futuro solo requiere registrar un módulo nuevo.
 */
export class ListDomainRegistry {
  private readonly modules: ListDomainModule[] = [];
  private readonly fallback: ListDomainModule;

  constructor(fallback: ListDomainModule, initialModules: ListDomainModule[] = []) {
    this.fallback = fallback;
    initialModules.forEach((mod) => this.register(mod));
  }

  register(mod: ListDomainModule): void {
    const existingIndex = this.modules.findIndex((m) => m.id === mod.id);
    if (existingIndex >= 0) {
      this.modules[existingIndex] = mod;
    } else {
      this.modules.push(mod);
    }
  }

  resolve(listIdOrView?: string, list?: CustomList | null): ListDomainModule {
    for (const mod of this.modules) {
      if (mod.id === 'generic') continue;
      if (mod.matches(listIdOrView, list)) {
        return mod;
      }
    }
    return this.fallback;
  }

  getById(id: ListDomainId): ListDomainModule {
    return this.modules.find((m) => m.id === id) || this.fallback;
  }

  getAll(): ListDomainModule[] {
    return [...this.modules, this.fallback];
  }
}

export const listDomainRegistry = new ListDomainRegistry(genericModule, [
  gimnasioModule,
  limpiezaModule,
  comprasModule,
]);
