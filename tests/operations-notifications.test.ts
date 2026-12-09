import {describe,it,expect} from "vitest";
import {parseSnapshot,assertSnapshotScope,type Snapshot,type NotificationRecord,type AnnouncementRecord} from "../src/operations/model";
import {visibleNotices,unreadIds,noticeDestination,announcementStatus,validAnnouncement} from "../src/operations/notifications";
const stamp="2026-12-09T04:00:00Z",expires="2026-12-10T04:00:00Z",now=Date.parse(stamp);
const notice:NotificationRecord={id:"n",kind:"reservation",title:"Reservation approved",body:"A reservation was approved.",important:false,room_id:"r",created_at:stamp,expires_at:expires,read_at:null};
const announcement:AnnouncementRecord={id:"a",title:"Campus notice",body:"Notice",audience:"instructor",important:true,created_at:stamp,expires_at:expires,withdrawn_at:null};
const seed=():Snapshot=>({server_time:stamp,revision:1,buildings:[],rooms:[],conditions:[],reservations:[],busy:[],tasks:[],notifications:[notice],announcements:[]});
describe("persistent notifications",()=>{
  it("filters expired items and derives unread IDs from the database receipt",()=>{
    const s=seed();s.notifications=[notice,{...notice,id:"read",read_at:stamp},{...notice,id:"expired",created_at:"2026-12-08T04:00:00Z",expires_at:stamp}];
    expect(visibleNotices(s,now).map(n=>n.id)).toEqual(["n","read"]);expect(unreadIds(visibleNotices(s,now))).toEqual(["n"]);expect(visibleNotices(s,Date.parse(expires))).toEqual([]);
  });
  it("routes authorized users to existing role pages",()=>{
    expect(noticeDestination(notice,"student")).toBe("reservations");expect(noticeDestination(notice,"security")).toBe("queue");expect(noticeDestination(notice,"admin")).toBe("reviews");
    expect(noticeDestination({...notice,kind:"academic"},"instructor")).toBe("academic");expect(noticeDestination({...notice,kind:"relocation"},"security")).toBe("relocations");
    expect(noticeDestination({...notice,kind:"safety"},"admin")).toBe("restrictions");expect(noticeDestination({...notice,kind:"announcement"},"student")).toBe("notifications");
  });
  it("checks announcement bounds and distinguishes withdrawn and expired records",()=>{
    expect(validAnnouncement("Title","Body","7")).toBe(true);expect(validAnnouncement(" ","Body","7")).toBe(false);expect(validAnnouncement("Title","Body","31")).toBe(false);
    expect(validAnnouncement("Title","x".repeat(2001),"7")).toBe(false);expect(validAnnouncement("Title","Body","1.5")).toBe(false);
    expect(announcementStatus(announcement,now)).toBe("Published");expect(announcementStatus(announcement,Date.parse(expires))).toBe("Expired");expect(announcementStatus({...announcement,withdrawn_at:stamp},now)).toBe("Withdrawn");
  });
  it("rejects malformed, oversized, duplicate or identity-bearing notifications",()=>{
    const s=seed();expect(parseSnapshot(s)).toEqual(s);expect(()=>parseSnapshot({...s,notifications:[notice,notice]})).toThrow();
    expect(()=>parseSnapshot({...s,notifications:Array.from({length:101},(_,i)=>({...notice,id:String(i)}))})).toThrow();
    expect(()=>parseSnapshot({...s,notifications:[{...notice,owner_id:"private"}]})).toThrow();
    expect(()=>parseSnapshot({...s,notifications:[{...notice,read_at:"not-a-date"}]})).toThrow();
    expect(()=>parseSnapshot({...s,notifications:[{...notice,expires_at:stamp}]})).toThrow();
  });
  it("rejects announcement management data for nonadmins and permits older schemas",()=>{
    const s=seed();s.announcements=[announcement];expect(assertSnapshotScope(parseSnapshot(s),"admin")).toEqual(s);
    for(const role of ["student","instructor","security"] as const)expect(()=>assertSnapshotScope(s,role)).toThrow();
    delete s.notifications;delete s.announcements;expect(parseSnapshot(s).notifications).toBeUndefined();
  });
});
