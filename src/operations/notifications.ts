import type { AppRole } from "../auth/types";
import type { AnnouncementRecord, NotificationRecord, NoticeAudience, Snapshot } from "./model";

export const NOTICE_CATEGORIES:Record<NotificationRecord["kind"],"Room Request"|"Release"|"Session"|"Security"|"Notice">={
  reservation:"Room Request",release:"Release",academic:"Session",relocation:"Room Request",safety:"Security",announcement:"Notice"
};
export const audienceLabel:Record<NoticeAudience,string>={all:"All roles",student:"Students",instructor:"Instructors",security:"Campus Security",admin:"Administrators"};
export function visibleNotices(snapshot:Snapshot|null,now:number):NotificationRecord[]{
  return (snapshot?.notifications??[]).filter(n=>Date.parse(n.expires_at)>now).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||a.id.localeCompare(b.id));
}
export function unreadIds(notices:NotificationRecord[]):string[]{
  return notices.filter(n=>n.read_at===null).map(n=>n.id);
}
export function noticeDestination(n:NotificationRecord,role:AppRole):string{
  if(n.kind==="announcement")return "notifications";
  if(n.kind==="relocation")return "relocations";
  if(n.kind==="safety")return role==="admin"?"restrictions":"directory";
  if(n.kind==="academic"&&role==="instructor")return "academic";
  return role==="admin"?"reviews":role==="security"?"queue":"reservations";
}
export function announcementStatus(a:AnnouncementRecord,now:number){
  return a.withdrawn_at?"Withdrawn":Date.parse(a.expires_at)<=now?"Expired":"Published";
}
export function validAnnouncement(title:string,body:string,days:string){
  const n=Number(days);
  return title.trim().length>0&&title.trim().length<=120&&body.trim().length>0&&body.trim().length<=2000&&Number.isInteger(n)&&n>=1&&n<=30;
}
