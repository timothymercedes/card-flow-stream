#!/usr/bin/env python3
"""Staff timesheets on this draft's separate data. No real staff shifts: test accounts only, no backfilled times."""
import sys,os,uuid
sys.path.insert(0,os.path.dirname(__file__))
from common import *
def main():
    run=uuid.uuid4().hex[:8]; m=Member('stm',run); a=Member('sta',run); b=Member('stb',run); owner=the_owner(run)
    for u in [a,b]: must(*svc('POST','/rest/v1/user_roles',{'user_id':u.id,'role':'admin'}))
    s,x=m.rpc('staff_clock_in',{}); check('ordinary member cannot clock in',s>=400 or x.get('ok') is False,(s,x))
    s,x=a.rpc('staff_clock_in',{}); check('staff must acknowledge monitoring before clock-in',s>=400 or x.get('ok') is False,(s,x))
    s,x=a.rpc('staff_time_status',{}); version=x.get('policy_version'); print('policy version:',version)
    must(*a.rpc('staff_time_acknowledge',{'_version':version})); s,x=a.rpc('staff_clock_in',{}); check('staff acknowledge and clock in',s==200,(s,x)); s2,x2=a.rpc('staff_clock_in',{}); check('no second overlapping shift',s2>=400 or (isinstance(x2,dict) and x2.get('ok') is False),(s2,x2))
    s,x=a.rpc('staff_break_start',{}); check('start break',s==200,(s,x)); s,x=a.rpc('staff_break_end',{}); check('end break',s==200,(s,x)); s,x=a.rpc('staff_clock_out',{}); check('clock out',s==200,(s,x))
    args={'_from':'2026-12-12T00:00:00Z','_to':'2026-12-14T00:00:00Z'}
    s,x=a.rpc('staff_time_my_shifts',args); check('staff see their recorded shift and break',s==200 and len(x)==1 and x[0]['clock_out'] is not None,(s,x)); s,y=b.rpc('staff_time_my_shifts',args); check('another staff member does not see it',s==200 and y==[],(s,y))
    s,y=a.rpc('owner_time_shifts',args); check('administrator cannot see company timesheets',s>=400,(s,y)); s,y=owner.rpc('owner_time_shifts',args); check('Owner can see company timesheets',s==200 and any(r['staff_id']==a.id for r in y),(s,len(y) if isinstance(y,list) else y))
    s,x=a.rpc('owner_time_set_activity_settings',{'_idle':300,'_away':900,'_reminder':1800}); check('staff cannot change monitoring thresholds',s>=400,(s,x))
    done()
main()
