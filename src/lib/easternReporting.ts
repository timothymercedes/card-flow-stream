const ZONE = 'America/New_York';
export function easternDate(date: Date) {
  const parts = new Intl.DateTimeFormat('en-US',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const value=(type:string)=>parts.find(p=>p.type===type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}
export function shiftCalendarDay(date:string,days:number) {
  const result=new Date(`${date}T12:00:00Z`);result.setUTCDate(result.getUTCDate()+days);return result.toISOString().slice(0,10);
}
export function easternMidnight(date:string) {
  const target=Date.parse(`${date}T00:00:00Z`);
  let estimate=target;
  for(let i=0;i<3;i++) {
    const p=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(estimate));
    const n=(type:string)=>Number(p.find(x=>x.type===type)?.value);
    const local=Date.UTC(n('year'),n('month')-1,n('day'),n('hour'),n('minute'),n('second'));
    estimate+=target-local;
  }
  return new Date(estimate).toISOString();
}
export function easternPeriod(now:Date,mode:'day'|'week'|'month'|'year') {
  let since=easternDate(now),until=since;
  if(mode==='week') {const weekday=new Date(`${since}T12:00:00Z`).getUTCDay();since=shiftCalendarDay(since,-((weekday+6)%7));until=shiftCalendarDay(since,6);}
  else if(mode==='month') {since=since.slice(0,7)+'-01';const next=new Date(`${since}T12:00:00Z`);next.setUTCMonth(next.getUTCMonth()+1);until=shiftCalendarDay(next.toISOString().slice(0,10),-1);}
  else if(mode==='year') {since=since.slice(0,4)+'-01-01';until=since.slice(0,4)+'-12-31';}
  return {since,until};
}
