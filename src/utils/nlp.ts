export interface ParsedNLPResult {
  times: string[];
  suggestedCategory?: string;
  suggestedCycleId?: string;
  suggestedDueDate?: Date;
  suggestedPriority?: 'none' | 'low' | 'medium' | 'high';
  cleanTitle: string;
  matchedFragments?: string[];
}

const MONTHS_ES: Record<string, number> = {
  enero: 0,
  febrero: 1,
  marzo: 2,
  abril: 3,
  mayo: 4,
  junio: 5,
  julio: 6,
  agosto: 7,
  septiembre: 8,
  setiembre: 8,
  octubre: 9,
  noviembre: 10,
  diciembre: 11,
};

const DAYS_ES: Record<string, number> = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  'miércoles': 3,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  'sábado': 6,
  sabado: 6,
};

function buildCalendarDate(year: number, monthIndex: number, day: number): Date | null {
  const d = new Date(year, monthIndex, day, 12, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== monthIndex || d.getDate() !== day) {
    return null;
  }
  return d;
}

/**
 * Motor de lenguaje natural avanzado para Recordatorios Elite.
 * Extrae fechas, horas, ciclos, prioridades y listas en español,
 * limpiando las expresiones temporales del título resultante.
 */
export function parseNaturalLanguage(text: string, referenceDate?: Date): ParsedNLPResult {
  if (!text) {
    return { times: [], cleanTitle: '', matchedFragments: [] };
  }

  const times: string[] = [];
  const matchedFragments: string[] = [];
  let cleanTitle = text;
  const now = referenceDate ? new Date(referenceDate.getTime()) : new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const stripFragment = (fragment: string) => {
    matchedFragments.push(fragment);
    cleanTitle = cleanTitle.replace(fragment, ' ');
  };

  // 1. Detección de Prioridades (!alta, !urgente, !media, !baja, !!!, !!, !)
  let suggestedPriority: 'none' | 'low' | 'medium' | 'high' | undefined = undefined;
  const highMatch = cleanTitle.match(/(!alta|!urgente|!high|!1|!!!)/i);
  if (highMatch) {
    suggestedPriority = 'high';
    cleanTitle = cleanTitle.replace(/(!alta|!urgente|!high|!1|!!!)/gi, ' ');
    matchedFragments.push(highMatch[0]);
  } else {
    const medMatch = cleanTitle.match(/(!media|!med|!2|!!)/i);
    if (medMatch) {
      suggestedPriority = 'medium';
      cleanTitle = cleanTitle.replace(/(!media|!med|!2|!!)/gi, ' ');
      matchedFragments.push(medMatch[0]);
    } else {
      const lowMatch = cleanTitle.match(/(!baja|!low|!3)/i);
      if (lowMatch) {
        suggestedPriority = 'low';
        cleanTitle = cleanTitle.replace(/(!baja|!low|!3)/gi, ' ');
        matchedFragments.push(lowMatch[0]);
      }
    }
  }

  // 2. Detección de Listas explícitas (@Lista)
  let suggestedCategory: string | undefined = undefined;
  const listMatch = cleanTitle.match(/@([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ-]+)/);
  if (listMatch) {
    suggestedCategory = listMatch[1].toLowerCase();
    stripFragment(listMatch[0]);
  }

  // 3. Detección de Ciclos explícitos (#Ciclo)
  let suggestedCycleId: string | undefined = undefined;
  const cycleMatch = cleanTitle.match(/#([a-zA-Z0-9_áéíóúñÁÉÍÓÚÑ-]+)/);
  if (cycleMatch) {
    const rawCycle = cycleMatch[1].toLowerCase();
    if (rawCycle.includes('dia') || rawCycle.includes('diari')) suggestedCycleId = 'cycle_day';
    else if (rawCycle.includes('sem') || rawCycle.includes('week')) suggestedCycleId = 'cycle_week';
    else if (rawCycle.includes('mes') || rawCycle.includes('mensu')) suggestedCycleId = 'cycle_month';
    else if (rawCycle.includes('anual') || rawCycle.includes('ano') || rawCycle.includes('año')) suggestedCycleId = 'cycle_year';
    stripFragment(cycleMatch[0]);
  }

  // 4. Detección de Horas y offsets relativos
  let suggestedDueDate: Date | undefined;

  // a) "en X horas"
  const inHoursMatch = cleanTitle.match(/\ben\s+(\d+)\s+horas?\b/i);
  if (inHoursMatch) {
    const hours = Number.parseInt(inHoursMatch[1], 10);
    if (Number.isFinite(hours) && hours > 0 && hours <= 168) {
      const target = new Date(now.getTime() + hours * 3600000);
      suggestedDueDate = target;
      times.push(
        `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`
      );
      stripFragment(inHoursMatch[0]);
    }
  }

  // b) "a las 18:30", "a la 1:15", "a las 8 pm", "y a las 8", "a las 9 de la noche"
  const timeRegex =
    /(?:y\s+)?(?:a\s+las?|a\s+la)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|de la mañana|de la tarde|de la noche)?(?=$|\s|[.,!?])/gi;
  const timeMatchesToStrip: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = timeRegex.exec(cleanTitle)) !== null) {
    let hour = Number.parseInt(match[1], 10);
    const minutesRaw = match[2] || '00';
    let minutes = Number.parseInt(minutesRaw, 10);
    const modifier = match[3]?.toLowerCase();

    if (Number.isNaN(hour) || hour < 0 || hour > 24) continue;
    if (Number.isNaN(minutes) || minutes < 0 || minutes > 59) minutes = 0;

    if (modifier) {
      if ((modifier.includes('pm') || modifier.includes('tarde') || modifier.includes('noche')) && hour < 12) {
        hour += 12;
      } else if ((modifier.includes('am') || modifier.includes('mañana')) && hour === 12) {
        hour = 0;
      }
    } else if (hour >= 1 && hour <= 6) {
      hour += 12;
    }

    if (hour === 24) hour = 0;

    times.push(`${String(hour).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`);
    timeMatchesToStrip.push(match[0]);
  }
  timeMatchesToStrip.forEach(stripFragment);

  // c) "mediodía" / "medianoche"
  const noonMatch = cleanTitle.match(/(?:a\s+)?\bmediod[íi]a\b/i);
  if (noonMatch) {
    times.push('12:00');
    stripFragment(noonMatch[0]);
  } else {
    const midnightMatch = cleanTitle.match(/(?:a\s+)?\bmedianoche\b/i);
    if (midnightMatch) {
      times.push('00:00');
      stripFragment(midnightMatch[0]);
    }
  }

  // 5. Detección de Ciclos implícitos
  const lowerClean = cleanTitle.toLowerCase();
  if (!suggestedCycleId) {
    if (/(todos los d[íi]as|diario|cada d[íi]a|diariamente)/.test(lowerClean)) {
      suggestedCycleId = 'cycle_day';
    } else if (/(cada semana|semanal|todos los (lunes|martes|mi[ée]rcoles|jueves|viernes|s[áa]bados|domingos))/.test(lowerClean)) {
      suggestedCycleId = 'cycle_week';
    } else if (/(cada mes|mensual|todos los meses)/.test(lowerClean)) {
      suggestedCycleId = 'cycle_month';
    } else if (/(cada a[ñn]o|anual|todos los a[ñn]os)/.test(lowerClean)) {
      suggestedCycleId = 'cycle_year';
    }
  }

  // 6. Detección de Fechas (relativas, días de semana y explícitas)
  if (!suggestedDueDate) {
    const afterTomorrowMatch = cleanTitle.match(/\bpasado\s+ma[ñn]ana\b/i);
    const tomorrowMatch = cleanTitle.match(/\bma[ñn]ana\b/i);
    const todayMatch = cleanTitle.match(/\bhoy\b/i);
    const nextWeekMatch = cleanTitle.match(/\b(?:la\s+)?pr[óo]xima\s+semana\b/i);
    const inDaysMatch = cleanTitle.match(/\ben\s+(\d+)\s+d[íi]as?\b/i);
    const explicitSpanishDate = cleanTitle.match(
      /(?:\bel\s+)?(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de|del)\s+(\d{4}))?\b/i
    );
    const slashDateMatch = cleanTitle.match(/(?:\bel\s+)?\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/i);

    if (todayMatch) {
      suggestedDueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
      stripFragment(todayMatch[0]);
    } else if (afterTomorrowMatch) {
      suggestedDueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2, 12, 0, 0, 0);
      stripFragment(afterTomorrowMatch[0]);
    } else if (tomorrowMatch) {
      suggestedDueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0, 0, 0);
      stripFragment(tomorrowMatch[0]);
    } else if (nextWeekMatch) {
      suggestedDueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 12, 0, 0, 0);
      stripFragment(nextWeekMatch[0]);
    } else if (inDaysMatch) {
      const days = Number.parseInt(inDaysMatch[1], 10);
      if (Number.isFinite(days) && days >= 0 && days <= 3650) {
        suggestedDueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12, 0, 0, 0);
        stripFragment(inDaysMatch[0]);
      }
    } else if (explicitSpanishDate) {
      const day = Number.parseInt(explicitSpanishDate[1], 10);
      const monthIndex = MONTHS_ES[explicitSpanishDate[2].toLowerCase()];
      let year = explicitSpanishDate[3] ? Number.parseInt(explicitSpanishDate[3], 10) : now.getFullYear();
      if (monthIndex !== undefined) {
        let candidate = buildCalendarDate(year, monthIndex, day);
        if (candidate && !explicitSpanishDate[3] && candidate.getTime() < startOfToday) {
          candidate = buildCalendarDate(year + 1, monthIndex, day);
        }
        if (candidate) {
          suggestedDueDate = candidate;
          stripFragment(explicitSpanishDate[0]);
        }
      }
    } else if (slashDateMatch) {
      const day = Number.parseInt(slashDateMatch[1], 10);
      const month = Number.parseInt(slashDateMatch[2], 10) - 1;
      let year = now.getFullYear();
      if (slashDateMatch[3]) {
        const rawYear = Number.parseInt(slashDateMatch[3], 10);
        year = rawYear < 100 ? 2000 + rawYear : rawYear;
      }
      let candidate = buildCalendarDate(year, month, day);
      if (candidate && !slashDateMatch[3] && candidate.getTime() < startOfToday) {
        candidate = buildCalendarDate(year + 1, month, day);
      }
      if (candidate) {
        suggestedDueDate = candidate;
        stripFragment(slashDateMatch[0]);
      }
    } else {
      for (const [dayName, dayIndex] of Object.entries(DAYS_ES)) {
        const regex = new RegExp(`(?:el|este|pr[óo]ximo)\\s+${dayName}\\b`, 'i');
        const weekdayMatch = cleanTitle.match(regex);
        if (weekdayMatch) {
          const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
          let diff = dayIndex - target.getDay();
          if (diff <= 0) diff += 7;
          target.setDate(target.getDate() + diff);
          suggestedDueDate = target;
          stripFragment(weekdayMatch[0]);
          break;
        }
      }
    }
  }

  // 7. Inferencia temática de Categoría por defecto si no se especificó @Lista
  const textLower = text.toLowerCase();
  if (!suggestedCategory) {
    const categoryKeywords: Record<string, string[]> = {
      limpieza: ['limpiar', 'barrer', 'fregar', 'basura', 'polvo', 'lavadora', 'ropa', 'fregadero', 'platos'],
      compras: ['comprar', 'supermercado', 'pan', 'leche', 'huevos', 'verdura', 'carne', 'tienda', 'amazon'],
      salud: ['médico', 'medico', 'dentista', 'cita', 'pastillas', 'farmacia', 'entrenar', 'gym', 'ejercicio'],
      trabajo: ['reunión', 'reunion', 'informe', 'email', 'cliente', 'proyecto', 'presentación', 'zoom', 'call'],
    };

    for (const [cat, keywords] of Object.entries(categoryKeywords)) {
      if (keywords.some((kw) => textLower.includes(kw))) {
        suggestedCategory = cat;
        break;
      }
    }
  }

  // Clean dangling prepositions and collapse whitespace
  cleanTitle = cleanTitle
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:para|el|a\s+las?|a\s+la|en)$/i, '')
    .replace(/\s*[,;]+\s*$/, '')
    .trim();

  if (!cleanTitle) {
    cleanTitle = text.replace(/\s+/g, ' ').trim();
  }

  return {
    times: [...new Set(times)],
    suggestedCategory,
    suggestedCycleId,
    suggestedDueDate,
    suggestedPriority,
    cleanTitle,
    matchedFragments,
  };
}
