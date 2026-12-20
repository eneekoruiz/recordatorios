import { describe, it, expect } from 'vitest';
import {
  isVitalHabitsList,
  isVitalHabitsSection,
  isVitalHabitTask,
  VITAL_HABITS_LIST_ID,
  VITAL_HABITS_SECTION_ID
} from '../../src/utils/vitalHabits';
import { isRoutineList } from '../../src/utils/specialLists';

describe('vitalHabits utility', () => {
  it('correctly detects vital habits lists in different id formats', () => {
    expect(isVitalHabitsList(VITAL_HABITS_LIST_ID)).toBe(true);
    expect(isVitalHabitsList('list_habitos_vitales')).toBe(true);
    expect(isVitalHabitsList('0b3992d5-17c9-42f1-a587-f01b5ed85da6:habitos_vitales')).toBe(true);
    expect(isVitalHabitsList('habitos')).toBe(true);
    expect(isVitalHabitsList('quehaceres')).toBe(false);
    expect(isVitalHabitsList('limpieza')).toBe(false);
    expect(isVitalHabitsList(null)).toBe(false);
    expect(isVitalHabitsList(undefined)).toBe(false);
  });

  it('correctly detects vital habits sections', () => {
    expect(isVitalHabitsSection(VITAL_HABITS_SECTION_ID)).toBe(true);
    expect(isVitalHabitsSection('sec_other', 'Hábitos vitales')).toBe(true);
    expect(isVitalHabitsSection('sec_other', 'Hábitos de vida')).toBe(true);
    expect(isVitalHabitsSection('sec_other', 'Cocina')).toBe(false);
  });

  it('correctly flags vital tasks by title, category, or section', () => {
    expect(isVitalHabitTask({ title: 'Beber agua' })).toBe(true);
    expect(isVitalHabitTask({ title: 'Comer' })).toBe(true);
    expect(isVitalHabitTask({ title: 'Desayunar' })).toBe(true);
    expect(isVitalHabitTask({ title: 'Almorzar' })).toBe(true);
    expect(isVitalHabitTask({ title: 'Cenar' })).toBe(true);
    expect(isVitalHabitTask({ title: 'Registrar estado diario' })).toBe(true);
    expect(isVitalHabitTask({ title: 'Lavar los platos', categoryId: 'habitos_vitales' })).toBe(true);
    expect(isVitalHabitTask({ title: 'Lavar los platos', sectionId: 'sec_habitos_vitales' })).toBe(true);
    expect(isVitalHabitTask({ title: 'Aspirar la casa', categoryId: 'limpieza' })).toBe(false);
  });

  it('ensures vital habits list is not misclassified as a routine cleaning list', () => {
    expect(isRoutineList(VITAL_HABITS_LIST_ID, { id: VITAL_HABITS_LIST_ID, name: 'Hábitos vitales' } as any)).toBe(false);
  });
});
