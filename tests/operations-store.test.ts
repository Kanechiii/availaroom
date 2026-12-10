import { describe, expect, it, vi } from "vitest";
import { INVALIDATION_WINDOW_MS, OperationsStore } from "../src/operations/store";
import { conditionLabel, manilaInstant, manilaInput, parseSnapshot, overlaps, type Command, type Snapshot, type OperationsGateway } from "../src/operations/model";

const time="2026-12-09T04:00:00.000Z";
const makeSnapshot=(revision=1):Snapshot=>({server_time:time,revision,buildings:[],rooms:[],conditions:[],reservations:[],busy:[],tasks:[]});
function deferred<T>(){let resolve!:(v:T)=>void;let reject!:(e:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};}
function fake(){
  let change=()=>{}, status=(_connected:boolean)=>{};
  const unsub=vi.fn();
  const gateway:OperationsGateway={
    snapshot:vi.fn(async()=>makeSnapshot()),
    execute:vi.fn(async(_c:Command)=>{}),
    subscribe:vi.fn((invalidate,connected)=>{change=invalidate;status=connected;return unsub;}),
  };
  return {gateway,unsub,change:()=>change(),connect:(v:boolean)=>status(v)};
}
const command:Command={kind:"condition",roomId:"room",action:"vacant",version:0};
async function ready(store:OperationsStore){store.start();await store.refresh();}

describe("role-scoped realtime operations store",()=>{
  it("does not claim live until a subscribed channel and successful snapshot",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"security");
    await ready(store);
    expect(store.getSnapshot().status).toBe("polling");
    f.connect(true);await store.refresh();
    expect(store.getSnapshot().status).toBe("live");
    f.connect(false);
    expect(store.getSnapshot().status).toBe("polling");
    store.stop();expect(f.unsub).toHaveBeenCalledOnce();expect(store.getSnapshot().snapshot).toBeNull();
  });
  it("keeps authorized records during refresh without fabricating an initial snapshot",async()=>{
    const f=fake(),first=deferred<Snapshot>(),store=new OperationsStore(f.gateway,"student");
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(first.promise);
    store.start();
    expect(store.getSnapshot()).toMatchObject({status:"connecting",snapshot:null,refreshing:true});
    const initial=store.refresh();first.resolve(makeSnapshot());await initial;
    const previous=store.getSnapshot().snapshot;
    const next=deferred<Snapshot>();vi.mocked(f.gateway.snapshot).mockReturnValueOnce(next.promise);
    const refresh=store.refresh();expect(store.getSnapshot().snapshot).toBe(previous);
    expect(store.getSnapshot().refreshing).toBe(true);
    next.resolve(makeSnapshot(2));await refresh;expect(store.getSnapshot().snapshot?.revision).toBe(2);
    expect(store.getSnapshot().refreshing).toBe(false);
    store.stop();expect(store.getSnapshot().snapshot).toBeNull();
  });
  it("clears refresh progress on failure, disconnection and stop without exposing another session",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"student");await ready(store);
    vi.mocked(f.gateway.snapshot).mockRejectedValueOnce(new Error("Network request failed"));
    await store.refresh();
    expect(store.getSnapshot()).toMatchObject({status:"error",refreshing:false});
    const pending=deferred<Snapshot>();
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(pending.promise);
    const old=store.refresh();
    expect(store.getSnapshot().refreshing).toBe(true);
    await Promise.resolve();store.setOnline(false);
    expect(store.getSnapshot()).toMatchObject({status:"offline",refreshing:false});
    store.stop();pending.resolve(makeSnapshot(3));await old;
    expect(store.getSnapshot()).toMatchObject({snapshot:null,refreshing:false});
  });
  it("coalesces invalidations and rejects older snapshots",async()=>{
    const f=fake(),pending=deferred<Snapshot>();
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(makeSnapshot(2));
    const store=new OperationsStore(f.gateway,"security");store.start();
    await Promise.resolve();
    f.change();f.change();f.change();
    expect(f.gateway.snapshot).toHaveBeenCalledTimes(1);
    const done=store.refresh();pending.resolve(makeSnapshot(1));await done;
    expect(f.gateway.snapshot).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().snapshot?.revision).toBe(2);
    vi.mocked(f.gateway.snapshot).mockResolvedValueOnce(makeSnapshot(1));
    await store.refresh();
    expect(store.getSnapshot().snapshot?.revision).toBe(2);
    expect(store.getSnapshot().status).toBe("error");
    expect(store.canWrite()).toBe(false);
    store.stop();
  });
  it("coalesces a paced burst of Realtime events into one bounded refresh",async()=>{
    vi.useFakeTimers();
    const f=fake(),store=new OperationsStore(f.gateway,"security");
    try{
      await ready(store);
      vi.mocked(f.gateway.snapshot).mockClear().mockResolvedValue(makeSnapshot(2));
      f.change();
      for(let i=0;i<4;i++){await vi.advanceTimersByTimeAsync(25);f.change();}
      expect(f.gateway.snapshot).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(INVALIDATION_WINDOW_MS-100);
      expect(f.gateway.snapshot).toHaveBeenCalledTimes(1);
      expect(store.getSnapshot().snapshot?.revision).toBe(2);
      f.change();await vi.advanceTimersByTimeAsync(INVALIDATION_WINDOW_MS);
      expect(f.gateway.snapshot).toHaveBeenCalledTimes(2);
    }finally{store.stop();vi.useRealTimers();}
  });
  it("flushes pending invalidation immediately for explicit refresh and mutation",async()=>{
    vi.useFakeTimers();
    const f=fake(),store=new OperationsStore(f.gateway,"security");
    try{
      await ready(store);vi.mocked(f.gateway.snapshot).mockClear();
      f.change();await store.refresh();
      expect(f.gateway.snapshot).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(INVALIDATION_WINDOW_MS);
      expect(f.gateway.snapshot).toHaveBeenCalledTimes(1);
      f.change();expect(await store.mutate(command)).toBe(true);
      expect(f.gateway.snapshot).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(INVALIDATION_WINDOW_MS);
      expect(f.gateway.snapshot).toHaveBeenCalledTimes(2);
    }finally{store.stop();vi.useRealTimers();}
  });
  it("cancels queued invalidations when offline or stopping a session",async()=>{
    vi.useFakeTimers();
    const f=fake(),store=new OperationsStore(f.gateway,"student");
    try{
      await ready(store);vi.mocked(f.gateway.snapshot).mockClear();
      f.change();store.setOnline(false);
      await vi.advanceTimersByTimeAsync(INVALIDATION_WINDOW_MS);
      expect(f.gateway.snapshot).not.toHaveBeenCalled();
      f.change();store.setOnline(true);await store.refresh();
      expect(f.gateway.snapshot).toHaveBeenCalledTimes(1);
      f.change();store.stop();
      await vi.advanceTimersByTimeAsync(INVALIDATION_WINDOW_MS);
      expect(f.gateway.snapshot).toHaveBeenCalledTimes(1);
      expect(store.getSnapshot().snapshot).toBeNull();
    }finally{store.stop();vi.useRealTimers();}
  });
  it("discards an old session response and unsubscribes",async()=>{
    const f=fake(),pending=deferred<Snapshot>();
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(pending.promise).mockResolvedValue(makeSnapshot(4));
    const store=new OperationsStore(f.gateway,"student");store.start();await Promise.resolve();
    const old=store.refresh();store.stop();store.start();await store.refresh();
    pending.resolve(makeSnapshot(99));await old;
    expect(store.getSnapshot().snapshot?.revision).toBe(4);
    expect(f.unsub).toHaveBeenCalledOnce();store.stop();
  });
  it("locks writes while pending and never updates records optimistically",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"security");await ready(store);
    const pending=deferred<void>();
    vi.mocked(f.gateway.execute).mockReturnValueOnce(pending.promise);
    const first=store.mutate(command);
    expect(store.getSnapshot().busy).toBe(true);
    expect(await store.mutate(command)).toBe(false);
    expect(f.gateway.execute).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().notice).toBeNull();
    expect(store.getSnapshot().snapshot?.revision).toBe(1);
    vi.mocked(f.gateway.snapshot).mockResolvedValue(makeSnapshot(2));
    pending.resolve();expect(await first).toBe(true);
    expect(store.getSnapshot().snapshot?.revision).toBe(2);
    expect(store.getSnapshot().notice?.variant).toBe("success");store.stop();
  });
  it("distinguishes confirmed writes from an unavailable follow-up snapshot",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"security");await ready(store);
    const read=deferred<Snapshot>();
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(read.promise);
    const pending=store.mutate(command);
    await vi.waitFor(()=>expect(f.gateway.execute).toHaveBeenCalledOnce());
    expect(store.getSnapshot().busy).toBe(true);
    expect(store.getSnapshot().notice).toBeNull();
    read.reject(new Error("private refresh failure"));
    expect(await pending).toBe(true);
    expect(store.getSnapshot().notice).toMatchObject({variant:"success",message:"Saved to the database, but the latest records could not be loaded. Refresh before continuing."});
    expect(store.canWrite()).toBe(false);
    await store.refresh();expect(store.canWrite()).toBe(true);
    expect(f.gateway.execute).toHaveBeenCalledOnce();
    store.stop();
  });
  it("does not repopulate records from a read started before a report authorization denial",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"admin");await ready(store);
    const read=deferred<Snapshot>();
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(read.promise);
    const pending=store.refresh();await Promise.resolve();
    f.gateway.report=vi.fn().mockRejectedValue({code:"42501"});
    await expect(store.loadReport({p_start:"2026-12-08",p_end:"2026-12-09",p_building_id:null})).rejects.toMatchObject({code:"42501"});
    expect(store.getSnapshot().snapshot).toBeNull();
    read.resolve(makeSnapshot(99));await pending;
    expect(store.getSnapshot().snapshot).toBeNull();
    expect(store.diagnostics().discardedSnapshots).toBe(1);
    expect(store.canWrite()).toBe(false);
    vi.mocked(f.gateway.snapshot).mockResolvedValue(makeSnapshot(2));await store.refresh();
    expect(store.getSnapshot().snapshot?.revision).toBe(2);
    store.stop();
  });
  it("ignores obsolete report denials after a successful reconnect",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"admin");await ready(store);
    const report=deferred<never>();f.gateway.report=vi.fn().mockReturnValue(report.promise);
    const pending=store.loadReport({p_start:"2026-12-08",p_end:"2026-12-09",p_building_id:null});
    const result=expect(pending).rejects.toThrow("Obsolete report response");
    store.setOnline(false);store.setOnline(true);await store.refresh();
    report.reject({code:"42501",message:"obsolete denial"});await result;
    expect(store.getSnapshot().snapshot).not.toBeNull();
    expect(store.canWrite()).toBe(true);store.stop();
  });
  it("refreshes an ambiguous write without retrying it or showing success",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"security");await ready(store);
    vi.mocked(f.gateway.execute).mockRejectedValueOnce(new Error("secret connection failure"));
    vi.mocked(f.gateway.snapshot).mockResolvedValue(makeSnapshot(2));
    expect(await store.mutate(command)).toBe(false);
    expect(f.gateway.execute).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().notice?.message).toContain("could not be confirmed");
    expect(store.getSnapshot().notice?.recovery).toBe("check-status");
    expect(store.getSnapshot().notice?.message).not.toContain("secret");
    expect(store.getSnapshot().snapshot?.revision).toBe(2);
    await store.refresh();expect(store.getSnapshot().notice?.variant).toBe("error");
    expect(f.gateway.execute).toHaveBeenCalledOnce();store.clearNotice();expect(store.getSnapshot().notice).toBeNull();store.stop();
  });
  it("blocks offline and expired snapshots and recovers on reconnection",async()=>{
    let now=0;const f=fake(),store=new OperationsStore(f.gateway,"security",()=>now);await ready(store);
    expect(store.canWrite()).toBe(true);now=46000;expect(store.canWrite()).toBe(false);
    await store.refresh();expect(store.canWrite()).toBe(true);store.setOnline(false);
    expect(store.getSnapshot().status).toBe("offline");expect(await store.mutate(command)).toBe(false);
    store.setOnline(true);await store.refresh();expect(store.canWrite()).toBe(true);store.stop();
  });
  it("clears cached records on authorization failures and rejects unexpected role scope",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"student");await ready(store);
    vi.mocked(f.gateway.snapshot).mockRejectedValueOnce({code:"42501"});
    await store.refresh();expect(store.getSnapshot().snapshot).toBeNull();expect(store.canWrite()).toBe(false);
    const unexpected=makeSnapshot(2);unexpected.tasks.push({id:"foreign",room_id:"room",starts_at:time,ends_at:time,status:"pending",updated_at:time,release_requested_at:null,released_at:null});
    vi.mocked(f.gateway.snapshot).mockResolvedValueOnce(unexpected);
    await store.refresh();expect(store.getSnapshot().snapshot).toBeNull();expect(store.getSnapshot().failure?.recovery).toBe("reauthenticate");
    store.stop();
  });
  it("discards pre-reconnect data and keeps writes locked until a new snapshot succeeds",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"security");await ready(store);
    const old=deferred<Snapshot>(),fresh=deferred<Snapshot>();
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    const pending=store.refresh();await Promise.resolve();
    store.setOnline(false);store.setOnline(true);f.connect(false);
    old.resolve(makeSnapshot(99));
    await vi.waitFor(()=>expect(store.diagnostics().discardedSnapshots).toBe(1));
    expect(store.getSnapshot().snapshot?.revision).toBe(1);
    expect(store.getSnapshot().status).toBe("connecting");
    expect(store.canWrite()).toBe(false);
    fresh.resolve(makeSnapshot(2));await pending;
    expect(store.getSnapshot().snapshot?.revision).toBe(2);
    expect(store.canWrite()).toBe(true);
    expect(store.diagnostics().networkTransitions).toBe(2);
    store.stop();
  });
  it("ignores obsolete errors from before reconnect",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"student");await ready(store);
    const old=deferred<Snapshot>();
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(old.promise).mockResolvedValueOnce(makeSnapshot(3));
    const pending=store.refresh();await Promise.resolve();
    store.setOnline(false);store.setOnline(true);
    old.reject({code:"42501",message:"old connection"});
    await pending;
    expect(store.getSnapshot().snapshot?.revision).toBe(3);
    expect(store.getSnapshot().failure).toBeNull();
    expect(store.diagnostics().discardedSnapshots).toBe(1);
    expect(store.diagnostics().snapshotFailures).toBe(0);
    store.stop();
  });
  it("exports only allowlisted session metrics and resets them on logout",async()=>{
    let now=100;const f=fake(),store=new OperationsStore(f.gateway,"student",()=>now);
    await ready(store);
    const attempt=deferred<Snapshot>();
    vi.mocked(f.gateway.snapshot).mockReturnValueOnce(attempt.promise);
    const pending=store.refresh();await Promise.resolve();now+=40;
    attempt.reject({code:"42501",message:"private email@example.invalid bearer fake-token",details:"raw response"});
    await pending;
    const d=store.diagnostics();
    expect(d).toMatchObject({version:1,status:"error",snapshotFailures:1,consecutiveFailures:1,lastSnapshotDurationMs:40,lastRecovery:"reauthenticate",snapshotAgeMs:null});
    expect(Object.keys(d).sort()).toEqual(["version","status","online","subscribed","snapshotAgeMs","lastRecovery","snapshotAttempts","snapshotSuccesses","snapshotFailures","discardedSnapshots","consecutiveFailures","lastSnapshotDurationMs","networkTransitions","subscriptionDisconnects","subscriptionErrors","writeFailures"].sort());
    expect(JSON.stringify(d)).not.toMatch(/email|fake-token|raw response|42501|student/);
    vi.mocked(f.gateway.snapshot).mockResolvedValue(makeSnapshot(2));await store.refresh();
    expect(store.diagnostics().consecutiveFailures).toBe(0);
    expect(store.diagnostics().snapshotFailures).toBe(1);
    store.stop();
    expect(store.diagnostics()).toMatchObject({snapshotAttempts:0,snapshotSuccesses:0,snapshotFailures:0,discardedSnapshots:0,lastSnapshotDurationMs:null,lastRecovery:null,online:false});
  });
  it("counts a dropped live channel only once per transition",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"security");await ready(store);
    f.connect(true);await store.refresh();f.connect(false);f.connect(false);
    expect(store.getSnapshot().status).toBe("polling");
    expect(store.diagnostics().subscriptionDisconnects).toBe(1);
    store.stop();
  });
  it("clears session records even if subscription cleanup throws",async()=>{
    const f=fake(),store=new OperationsStore(f.gateway,"student");await ready(store);
    f.unsub.mockImplementation(()=>{throw new Error("cleanup error");});
    expect(()=>store.stop()).not.toThrow();
    expect(store.getSnapshot().snapshot).toBeNull();
    expect(store.diagnostics().snapshotAttempts).toBe(0);
  });
  it("never substitutes fabricated data if the gateway is missing",()=>{
    const store=new OperationsStore(null,"admin");store.start();
    expect(store.getSnapshot().status).toBe("error");expect(store.getSnapshot().snapshot).toBeNull();expect(store.canWrite()).toBe(false);store.stop();
  });
});
describe("campus availability and input semantics",()=>{
  it("uses Philippine time regardless of device zone",()=>{
    expect(manilaInstant("2026-12-09T12:00")).toBe(time);
    expect(manilaInput(Date.parse(time))).toBe("2026-12-09T12:00");
    expect(manilaInstant("2026-02-30T12:00")).toBeNull();
    expect(manilaInstant("2026-12-09T25:00")).toBeNull();
  });
  it("permits back-to-back intervals and detects overlaps",()=>{
    expect(overlaps(time,"2026-12-09T05:00:00Z","2026-12-09T05:00:00Z","2026-12-09T06:00:00Z")).toBe(false);
    expect(overlaps(time,"2026-12-09T05:00:00Z","2026-12-09T04:59:00Z","2026-12-09T06:00:00Z")).toBe(true);
  });
  it("labels expired observations without clearing restrictions",()=>{
    const c={room_id:"r",state:"vacant" as const,observed_at:time,version:1,updated_at:time,restriction_reason:null};
    expect(conditionLabel(c,Date.parse(time)+60_000)).toBe("Verified vacant");
    expect(conditionLabel(c,Date.parse(time)+16*60_000)).toBe("Observation outdated");
    expect(conditionLabel({...c,state:"restricted"},Date.parse(time)+16*60_000)).toBe("Safety restricted");
  });
  it("rejects malformed snapshots, rather than rendering an empty directory",()=>{
    expect(parseSnapshot(makeSnapshot())).toEqual(makeSnapshot());
    expect(()=>parseSnapshot({revision:1})).toThrow();
    expect(()=>parseSnapshot({...makeSnapshot(),rooms:[{id:"fake"}]})).toThrow();
  });
});
