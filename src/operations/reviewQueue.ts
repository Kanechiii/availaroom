import type { Task } from "./model";

export type ReviewView = "current" | "pending" | "history" | "booked" | "all";
type ReviewGroup = "pending" | "booked" | "history";

// Expired pending requests still require a decision and remain visible.
// Only unreleased approved bookings whose interval has not ended are current.
export function reviewGroup(record: Task, now: number): ReviewGroup {
  if (record.status === "pending") return "pending";
  if (record.status === "approved" && !record.released_at && Date.parse(record.ends_at) > now) return "booked";
  return "history";
}

export function reviewCounts(records: readonly Task[], now: number) {
  const counts = { pending: 0, booked: 0, history: 0, total: records.length };
  for (const record of records) counts[reviewGroup(record, now)]++;
  return counts;
}

export function reviewRecords<T extends Task>(records: readonly T[], view: ReviewView, now: number): T[] {
  const rank = (record: Task) => {
    const group = reviewGroup(record, now);
    return group === "pending" ? (Date.parse(record.starts_at) > now ? 0 : 1) : group === "booked" ? 2 : 3;
  };
  return records.filter(record => {
    const group = reviewGroup(record, now);
    return view === "all" || (view === "current" ? group !== "history" : group === view);
  }).sort((a, b) => {
    const priority = rank(a) - rank(b);
    if (priority) return priority;
    const difference = Date.parse(a.starts_at) - Date.parse(b.starts_at);
    return (reviewGroup(a, now) === "history" ? -difference : difference) || a.id.localeCompare(b.id);
  });
}
