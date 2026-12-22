import { describe, expect, it } from 'vitest';
import { gymSectionHeading } from '../../src/components/gym/gymRoutineData';

describe('gymSectionHeading', () => {
  it('parte «Día N: foco» en etiqueta y foco', () => {
    expect(gymSectionHeading('Día 1: Tren Superior A')).toEqual({ label: 'Día 1', focus: 'Tren Superior A' });
    expect(gymSectionHeading('dia 3 - Pierna')).toEqual({ label: 'Día 3', focus: 'Pierna' });
  });

  it('conserva el detalle entre paréntesis en el foco', () => {
    expect(gymSectionHeading('Día 1: Empuje (Pecho, Hombro, Tríceps)')).toEqual({ label: 'Día 1', focus: 'Empuje (Pecho, Hombro, Tríceps)' });
  });

  it('acepta prefijos cortos como «Diaria:»', () => {
    expect(gymSectionHeading('Diaria: Core y Estiramientos')).toEqual({ label: 'Diaria', focus: 'Core y Estiramientos' });
  });

  it('no parte nombres sin etiqueta ni frases con dos puntos al final', () => {
    expect(gymSectionHeading('Cardio')).toBeNull();
    expect(gymSectionHeading('Calentamiento largo antes de empezar: movilidad')).toBeNull();
    expect(gymSectionHeading('')).toBeNull();
  });
});
