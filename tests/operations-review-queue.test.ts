import { describe, expect, it } from "vitest";
import { reviewCounts, reviewRecords } from "../src/operations/reviewQueue";
import type { Task } from "../src/operations/model";

const now = Date.parse("2026-12-11T04:00:00Z");
const iso = (hours: number) => new Date(now + hours * 3600000).toISOString();
const task = (id: string, status: Task["status"], start: number, end: number, extra: Partial<Task> = {}): Task => ({
  id, room_id: "room", status, starts_at: iso(start), ends_at: iso(end), updated_at: iso(-1),
  release_requested_at: null, released_at: null, ...extra,
});
const records = [
  task("cancelled","cancelled",4,5),
  task("past","approved",-3,-2),
  task("future-booked","approved",5,6),
  task("expired-pending","pending",-2,-1),
  task("upcoming-pending","pending",1,2),
  task("active","approved",-1,1),
  task("released","approved",-1,1,{released_at:iso(0)}),
  task("rejected","rejected",2,3),
];

describe("administrator review views", () => {
  it("keeps cancelled and ended records out of the default current queue without losing history", () => {
    expect(reviewCounts(records,now)).toEqual({pending:2,booked:2,history:4,total:8});
    expect(reviewRecords(records,"current",now).map(r=>r.id)).toEqual(["upcoming-pending","expired-pending","active","future-booked"]);
    expect(reviewRecords(records,"pending",now).map(r=>r.id)).toEqual(["upcoming-pending","expired-pending"]);
    expect(reviewRecords(records,"booked",now).map(r=>r.id)).toEqual(["active","future-booked"]);
    expect(reviewRecords(records,"history",now).map(r=>r.id)).toEqual(["cancelled","rejected","released","past"]);
    expect(reviewRecords(records,"all",now)).toHaveLength(records.length);
    expect(records[0].id).toBe("cancelled");
  });
  it("moves an approved booking into history at its ending boundary and retains expired requests for review", () => {
    expect(reviewRecords(records,"current",now+6*3600000).map(r=>r.id)).toEqual(["expired-pending","upcoming-pending"]);
    expect(reviewCounts([],now)).toEqual({pending:0,booked:0,history:0,total:0});
  });
});
