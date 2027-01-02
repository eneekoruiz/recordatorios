import{describe,it,expect}from'vitest';
import{isDueOn,parsePatternText,patternLabel,intervalDaysFor}from'../../shared/recurrence.js';
describe('patrones',()=>{
 it('intervalo 3 semanas',()=>{expect(isDueOn({type:'interval',days:21},new Date(2027,0,22),new Date(2027,0,1))).toBe(true);expect(isDueOn({type:'interval',days:21},new Date(2027,0,10),new Date(2027,0,1))).toBe(false);});
 it('L-X-V',()=>{expect(parsePatternText('lunes miércoles viernes')).toEqual({type:'weekdays',days:[1,3,5]});expect(isDueOn({type:'weekdays',days:[1,3,5]},new Date(2027,0,4))).toBe(true);});
 it('estacional plantas',()=>{const p=parsePatternText('estacional plantas');expect(intervalDaysFor(p,new Date(2027,0,2))).toBe(21);expect(intervalDaysFor(p,new Date(2027,6,2))).toBe(14);expect(patternLabel(p)).toContain('Estacional');});
 it('cada 3 semanas texto',()=>expect(parsePatternText('cada 3 semanas')).toEqual({type:'interval',days:21}));
});
