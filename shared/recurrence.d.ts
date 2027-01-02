export type RecurrencePattern={type:'interval',days:number}|{type:'weekdays',days:number[]}|{type:'seasonal',summerDays:number,winterDays:number};
export function normalizePattern(p:unknown):RecurrencePattern|null;
export function intervalDaysFor(p:unknown,date?:Date):number|null;
export function isDueOn(p:unknown,date?:Date,lastDone?:Date|number|string|null):boolean;
export function patternLabel(p:unknown):string;
export function parsePatternText(text?:string):RecurrencePattern|null;
