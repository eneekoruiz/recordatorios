// Patrones de recurrencia especiales: intervalo, días de semana y estacional.
// {type:'interval',days:21} {type:'weekdays',days:[1,3,5]} (0=domingo)
// {type:'seasonal',summerDays:14,winterDays:21} verano jun-sep.
export function normalizePattern(p){if(!p||typeof p!=='object')return null;
 if(p.type==='interval'&&p.days>0)return{type:'interval',days:Math.round(p.days)};
 if(p.type==='weekdays'&&Array.isArray(p.days)&&p.days.length)return{type:'weekdays',days:[...new Set(p.days.filter(d=>d>=0&&d<=6))].sort()};
 if(p.type==='seasonal'&&p.summerDays>0&&p.winterDays>0)return{type:'seasonal',summerDays:Math.round(p.summerDays),winterDays:Math.round(p.winterDays)};
 return null;}
export function intervalDaysFor(p,date=new Date()){const n=normalizePattern(p);if(!n)return null;
 if(n.type==='interval')return n.days;
 if(n.type==='seasonal'){const m=date.getMonth()+1;return m>=6&&m<=9?n.summerDays:n.winterDays;}
 return null;}
const dayStart=d=>{const x=new Date(d);x.setHours(0,0,0,0);return x;};
export function isDueOn(p,date=new Date(),lastDone=null){const n=normalizePattern(p);if(!n)return false;
 if(n.type==='weekdays')return n.days.includes(date.getDay())&&(!lastDone||dayStart(lastDone)<dayStart(date));
 if(!lastDone)return true;
 const diff=Math.round((dayStart(date)-dayStart(lastDone))/864e5);
 return diff>=intervalDaysFor(n,date);}
export function patternLabel(p){const n=normalizePattern(p);if(!n)return'';
 if(n.type==='interval')return n.days%7===0?`Cada ${n.days/7} semana${n.days>7?'s':''}`:`Cada ${n.days} días`;
 if(n.type==='weekdays'){const names=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];return n.days.map(d=>names[d]).join(', ');}
 return `Estacional: verano cada ${n.summerDays/7} sem., invierno cada ${n.winterDays/7} sem.`;}
export function parsePatternText(text=''){const t=text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 if(t.includes('estacional')||t.includes('plantas'))return{type:'seasonal',summerDays:14,winterDays:21};
 const wd=[['domingo',0],['lunes',1],['martes',2],['miercoles',3],['jueves',4],['viernes',5],['sabado',6]].filter(([n])=>t.includes(n)).map(([,d])=>d);
 if(wd.length>1)return{type:'weekdays',days:wd};
 const m=t.match(/cada\s+(\d+)\s*(semanas?|dias?)/);if(m)return{type:'interval',days:+m[1]*(m[2].startsWith('semana')?7:1)};
 return null;}
