import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe,expect,it} from "vitest";
import {DashboardSkeleton,InboxSkeleton,ReportResultsSkeleton} from "../src/operations/Skeletons";
import type {AppRole} from "../src/auth/types";

const pages:Record<AppRole,string[]>={
  student:["directory","request","reservations","map","relocations","notifications"],
  instructor:["directory","request","reservations","map","academic","relocations","notifications"],
  security:["queue","directory","map","relocations","notifications"],
  admin:["reviews","directory","restrictions","inventory","map","academic","relocations","notifications","reports"],
};
describe("dashboard loading placeholders",()=>{
  it("covers each authorized navigation section without real actions or business records",()=>{
    for(const role of Object.keys(pages) as AppRole[]){
      for(const nav of pages[role]){
        const html=renderToStaticMarkup(createElement(DashboardSkeleton,{role,nav,title:"Section"}));
        expect(html).toContain('data-skeleton-section="'+nav+'"');
        expect(html).toContain('aria-busy="true"');
        expect(html).toContain('role="status"');
        expect(html).toContain("ops-skeleton-block");
        expect(html).not.toMatch(/<(?:button|input|select|textarea|a)(?:\s|>)/);
        expect(html).not.toMatch(/data-(?:room-id|record-id|report-kpi|notice-id)=/);
      }
    }
  });
  it("matches class, room, map and review layouts without fabricated counts",()=>{
    expect(renderToStaticMarkup(createElement(DashboardSkeleton,{role:"instructor",nav:"academic",title:"My class schedule"}))).toContain('data-skeleton-kind="class"');
    expect(renderToStaticMarkup(createElement(DashboardSkeleton,{role:"student",nav:"directory",title:"Directory"}))).toContain("ops-directory-overview");
    expect(renderToStaticMarkup(createElement(DashboardSkeleton,{role:"admin",nav:"reviews",title:"Review"}))).toContain("ops-review-overview");
    expect(renderToStaticMarkup(createElement(DashboardSkeleton,{role:"security",nav:"map",title:"Map"}))).toContain("ops-skeleton-map");
  });
  it("bounds report placeholder rows to the selected interval and does not render report values",()=>{
    for(const [days,expected] of [[1,1],[7,7],[30,30],[90,90],[500,90],[NaN,7]]){
      const html=renderToStaticMarkup(createElement(ReportResultsSkeleton,{days}));
      expect((html.match(/class="ops-report-bar"/g)??[])).toHaveLength(expected);
      expect(html).not.toContain("data-report-kpi=");
      expect(html).toContain('data-report-skeleton');
    }
  });
  it("shows a loading inbox rather than an invented notification or empty state",()=>{
    const html=renderToStaticMarkup(createElement(InboxSkeleton));
    expect(html).toContain("Loading updates");
    expect(html).not.toContain("No notifications");
    expect(html).not.toContain("<button");
  });
});
