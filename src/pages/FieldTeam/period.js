// Calendar periods in IST: Monday-Sunday, Gregorian month/year.
export function periodRange(anchor,period){
 const d=new Date(anchor+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(anchor)||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==anchor)return null;
 const from=new Date(d),to=new Date(d);
 if(period==='Week'){const offset=(d.getUTCDay()+6)%7;from.setUTCDate(d.getUTCDate()-offset);to.setUTCDate(d.getUTCDate()+6-offset);}
 if(period==='Month'){from.setUTCDate(1);to.setUTCMonth(d.getUTCMonth()+1,0);}
 if(period==='Year'){from.setUTCMonth(0,1);to.setUTCMonth(11,31);}
 return {from:from.toISOString().slice(0,10),to:to.toISOString().slice(0,10)};
}
export function shiftAnchor(anchor,period,direction){
 const r=periodRange(anchor,period);if(!r)return anchor;
 const d=new Date((direction<0?r.from:r.to)+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+direction);return d.toISOString().slice(0,10);
}
