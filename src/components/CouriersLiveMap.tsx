import {useEffect,useMemo,useState,useRef} from 'react';
import {supabase} from '../lib/supabase';import type {Order,Store} from '../types';
import {TrackingMap} from './TrackingMap';import {trackingStatusText} from './OrderMap';
import {startTrackingObserver,type ObservedTracking} from '../services/trackingObserver';import {useOsmRoute} from '../services/useOsmRoute';
import {subscribeCourierLocation} from '../services/subscribeCourierLocation';
import {cleanCourierName} from '../utils/sanitizeName';
/** Admin map: bounded, per-active-order documents. No blanket tracking collection listener. */
export function CouriersLiveMap({orders,stores:_stores,couriers,connected}:{orders:Order[];stores:Store[];couriers:Array<{id:string;name:string;phone:string;avatarUrl?:string;avatar_url?:string}>;connected:boolean}){
 const [uid,setUid]=useState<string>(),[states,setStates]=useState<Record<string,ObservedTracking>>({}),[selected,setSelected]=useState(''),[search,setSearch]=useState('');
 useEffect(()=>{
  let active=true;
  void supabase.auth.getUser().then(({data:{user}})=>{if(active)setUid(user?.id)});
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>setUid(session?.user.id));
  return()=>{active=false;subscription.unsubscribe()};
 },[]);
 const active=orders.filter(o=>o.orderStatus==='with_courier'&&o.courierId),assignments=active.slice(0,50).map(o=>`${o.courierId}:${o.id}`).sort().join('|');
 const subscriptions=useRef(new Map<string,()=>void>());
 useEffect(()=>{setStates({});return()=>{subscriptions.current.forEach(stop=>stop());subscriptions.current.clear()}},[uid]);
 useEffect(()=>{
  const wanted=new Set(uid?active.slice(0,50).map(order=>order.courierId!).filter(Boolean):[]);
  for(const[id,stop]of subscriptions.current)if(!wanted.has(id)){stop();subscriptions.current.delete(id)}
  setStates(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>active.some(order=>order.id===id&&wanted.has(order.courierId!)))));
  for(const courierId of wanted)if(!subscriptions.current.has(courierId))subscriptions.current.set(courierId,startTrackingObserver({orderStatus:'with_courier',notify:state=>{if(uid)setStates(prev=>({...prev,...Object.fromEntries(active.filter(order=>order.courierId===courierId).map(order=>[order.id,state]))}))},listen:(next,error)=>subscribeCourierLocation(courierId,next,error)}));
 },[uid,assignments]);

 const courierById=useMemo(()=>new Map(couriers.map(c=>[c.id,c])),[couriers]);
 const visible=active.slice(0,50).filter(o=>`${o.orderNumber} ${cleanCourierName(o.courierName, o.courierPhone)} ${o.ministry||''}`.includes(search));
 const order=visible.find(o=>o.id===selected)||visible[0],state=order?states[order.id]:null;
 const {route,remaining}=useOsmRoute(state?.status==='tracking'?state.point:null,order?.coordinates,order?.id);
 const peers=useMemo(()=>active.slice(0,50).flatMap(o=>states[o.id]?.point&&o.id!==order?.id?[{id:o.id,point:states[o.id].point!,label:`${cleanCourierName(o.courierName, o.courierPhone)} · ${o.orderNumber}`,stale:states[o.id].status!=='tracking'}]:[]),[assignments,states,order?.id]);
 return <section aria-label="خريطة المناديب والرحلات الحية" className="rounded-2xl border bg-white p-4 space-y-3" dir="rtl">
 <h2 className="font-bold text-lg">خريطة المناديب والرحلات الحية</h2><p role="status">{connected?'اتصال الإدارة متاح':'اتصال الإدارة غير مؤكد'} · {active.length} رحلة توصيل · {couriers.length} مندوب مسجل</p>
 <label>البحث في الرحلات<input value={search} onChange={e=>setSearch(e.target.value)} className="block w-full border rounded-lg p-2" placeholder="ابحث برقم الطلب أو اسم المندوب أو الوجهة..."/></label>
 {active.length>50&&<p>تعرض الخريطة أول 50 رحلة نشطة لتقييد عدد الاشتراكات.</p>}
 <div className="grid gap-4 lg:grid-cols-3"><div className="lg:col-span-2">{order?<><TrackingMap mapKey={order.id} point={state?.point} destination={order.coordinates} route={state?.status==='tracking'?route:null} live={state?.status==='tracking'} peers={peers} onSelectPeer={setSelected}/><p>{trackingStatusText[state?.status||'waiting']}</p>{remaining&&state?.status==='tracking'&&<p>{route?.isFallback?'تقدير خط مستقيم':'المتبقي تقديريًا'}: {Math.ceil(remaining.durationSeconds/60)} دقيقة</p>}</>:<p>لا توجد رحلات توصيل مطابقة. لا تُعرض مواقع افتراضية.</p>}</div>
 <div className="space-y-2 max-h-96 overflow-y-auto">{visible.map(o=>{const courierMeta=o.courierId?courierById.get(o.courierId):undefined;const avatar=courierMeta?.avatarUrl||courierMeta?.avatar_url||(o as any).courierAvatar;const cName=cleanCourierName(o.courierName, o.courierPhone);return <button type="button" key={o.id} aria-pressed={o.id===order?.id} className="flex items-center gap-2.5 w-full rounded-xl border p-2.5 text-right cursor-pointer hover:bg-slate-50 transition" onClick={()=>setSelected(o.id)}>{avatar?<img src={avatar} alt={cName} className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0 bg-slate-100" onError={e=>{(e.currentTarget as HTMLImageElement).style.display='none'}}/>:<span className="w-9 h-9 rounded-full bg-orange-100 text-orange-700 border border-orange-200 flex items-center justify-center font-black text-xs shrink-0">{cName?cName.trim().charAt(0):'ك'}</span>}<div className="min-w-0 flex-1"><strong className="block truncate">{o.orderNumber} · {cName}</strong><span className="block text-xs text-slate-500">{trackingStatusText[states[o.id]?.status||'waiting']}</span></div></button>})}</div></div>
 </section>;
}
