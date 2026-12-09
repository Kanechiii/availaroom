import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { AppRole } from "../auth/types";
import type { OperationsGateway } from "./model";
import { OperationsStore } from "./store";

export function useOperations(gateway:OperationsGateway|null,role:AppRole){
  const store=useMemo(()=>new OperationsStore(gateway,role),[gateway,role]);
  const state=useSyncExternalStore(store.subscribe,store.getSnapshot);
  const [clock,setClock]=useState(Date.now);
  useEffect(()=>{
    const online=()=>store.setOnline(navigator.onLine);
    const refresh=()=>{if(document.visibilityState==="visible")void store.refresh();};
    const timer=window.setInterval(refresh,15_000);
    const ticker=window.setInterval(()=>setClock(Date.now()),1000);
    store.start(navigator.onLine);
    window.addEventListener("online",online);
    window.addEventListener("offline",online);
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      window.clearInterval(timer);window.clearInterval(ticker);
      window.removeEventListener("online",online);window.removeEventListener("offline",online);
      window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);
      store.stop();
    };
  },[store]);
  const now=state.snapshot?Date.parse(state.snapshot.server_time)+Math.max(0,clock-state.receivedAt):clock;
  return {store,state,now,writable:store.canWrite()};
}
