import {useEffect,useRef} from 'react';
import L from 'leaflet';import 'leaflet/dist/leaflet.css';
import {courierPhotoOrDefault,courierPin} from '../lib/courierPin';
import {OSM_CONFIG,type Coordinates,type RouteResult} from '../services/osmRouting';

const valid=(p?:Coordinates|null)=>p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180&&(p.latitude!==0||p.longitude!==0);

const SVG_ICONS = {
  courier: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>',
  customer: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
  store: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M2 7h20"/></svg>',
  peer: '<svg width="12" height="12" viewBox="0 0 24 24" fill="white" stroke="none"><circle cx="12" cy="12" r="7"/></svg>',
};

const svgPin=(kind:keyof typeof SVG_ICONS,color:string,size=32,photo?:string|null)=>L.divIcon({
  className:'tracking-map-pin',
  html:courierPin(`<span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border:2.5px solid #fff;border-radius:9999px;background:${color};box-shadow:0 3px 10px rgba(15,23,42,0.28);">${SVG_ICONS[kind]}</span>`,photo,color),
  iconSize:[size,size],
  iconAnchor:[size/2,size/2],
});

/** Read-only view. Coordinates update markers, never rebuild the Leaflet instance. No Firebase access. */
export interface TrackingPeer {id:string;point:Coordinates;label:string;stale?:boolean}

export function TrackingMap({
  mapKey,
  point,
  destination,
  store,
  route,
  peers=[],
  onSelectPeer,
  live=true,
  height=280,
  courierPhoto:ownPhoto,
}:{
  mapKey:string;
  point?:Coordinates|null;
  destination?:Coordinates|null;
  store?:Coordinates|null;
  route?:RouteResult|null;
  peers?:TrackingPeer[];
  onSelectPeer?:(id:string)=>void;
  live?:boolean;
  height?:number;
  /** The courier's own photo, shown on his pin. */
  courierPhoto?:string|null;
}){
 const container=useRef<HTMLDivElement>(null),map=useRef<L.Map|null>(null),courier=useRef<L.Marker|null>(null),customer=useRef<L.Marker|null>(null),storeMarker=useRef<L.Marker|null>(null),line=useRef<L.Polyline|null>(null),frame=useRef<number>(0),fitted=useRef(false);
 const courierPhoto=courierPhotoOrDefault(ownPhoto);
 const shownPhoto=useRef<string|null|undefined>(undefined);
 const peerMarkers=useRef(new Map<string,L.Marker>());
 const hasCenter=!!(valid(destination)||valid(point)||valid(store)||peers.some(p=>valid(p.point)));
 useEffect(()=>{
  if(!container.current||!hasCenter)return;
  const center=valid(destination)?destination!:valid(point)?point!:valid(store)?store!:peers.find(p=>valid(p.point))!.point;
  const instance=L.map(container.current,{attributionControl:true,scrollWheelZoom:false}).setView([center.latitude,center.longitude],15);
  map.current=instance;
  L.tileLayer(OSM_CONFIG.tileUrl,{attribution:OSM_CONFIG.attribution,maxZoom:19}).addTo(instance);
  const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(()=>instance.invalidateSize()):null;
  observer?.observe(container.current);
  return()=>{
   cancelAnimationFrame(frame.current);
   observer?.disconnect();
   instance.remove();
   map.current=null;
   courier.current=null;
   customer.current=null;
   storeMarker.current=null;
   line.current=null;
   fitted.current=false;
   peerMarkers.current.clear();
  };
 },[mapKey,hasCenter]);
 useEffect(()=>{
  const instance=map.current;if(!instance)return;
  if(valid(store)){
   const location:L.LatLngExpression=[store!.latitude,store!.longitude];
   if(!storeMarker.current) storeMarker.current=L.marker(location,{icon:svgPin('store','#0F172A',30),title:'موقع المتجر'}).addTo(instance);
   else storeMarker.current.setLatLng(location);
  } else if(storeMarker.current){
   storeMarker.current.remove();
   storeMarker.current=null;
  }
  if(valid(destination)){
   const location:L.LatLngExpression=[destination!.latitude,destination!.longitude];
   if(!customer.current) customer.current=L.marker(location,{icon:svgPin('customer','#08766B',32),title:'وجهة تسليم العميل'}).addTo(instance);
   else customer.current.setLatLng(location);
  } else if(customer.current){
   customer.current.remove();
   customer.current=null;
  }
  if(!valid(point)&&courier.current){
   cancelAnimationFrame(frame.current);
   courier.current.remove();
   courier.current=null;
  }
  if(!route&&line.current){line.current.remove();line.current=null;}
  if(valid(point)){
   const target=L.latLng(point!.latitude,point!.longitude);
   if(courier.current&&shownPhoto.current!==courierPhoto)courier.current.setIcon(svgPin('courier','#FF5900',40,courierPhoto));
   shownPhoto.current=courierPhoto;
   if(!courier.current) courier.current=L.marker(target,{icon:svgPin('courier','#FF5900',40,courierPhoto),title:'موقع المندوب'}).addTo(instance);
   else{
    cancelAnimationFrame(frame.current);
    const marker=courier.current,start=marker.getLatLng(),at=performance.now();
    const duration=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches?0:800;
    const animate=(now:number)=>{const t=duration?Math.min(1,(now-at)/duration):1;marker.setLatLng([start.lat+(target.lat-start.lat)*t,start.lng+(target.lng-start.lng)*t]);if(t<1)frame.current=requestAnimationFrame(animate)};
    frame.current=requestAnimationFrame(animate);
   }
  }
  courier.current?.setOpacity(live?1:.55);
  if(route?.polyline.length){
   if(!line.current) line.current=L.polyline(route.polyline,{color:route.isFallback?'#64748B':'#b83f00',weight:4,dashArray:route.isFallback?'6 6':undefined}).addTo(instance);
   else line.current.setLatLngs(route.polyline);
  }
  const visible=new Set(peers.filter(p=>valid(p.point)).map(p=>p.id));
  for(const [id,marker]of peerMarkers.current)if(!visible.has(id)){marker.remove();peerMarkers.current.delete(id)}
  for(const peer of peers){
   if(!valid(peer.point))continue;
   let marker=peerMarkers.current.get(peer.id);
   if(!marker){
    const label=document.createElement('span');
    label.textContent=peer.label;
    marker=L.marker([peer.point.latitude,peer.point.longitude],{icon:svgPin('peer',peer.stale?'#64748B':'#08766B',24),title:peer.label}).addTo(instance).bindTooltip(label);
    marker.on('click',()=>onSelectPeer?.(peer.id));
    peerMarkers.current.set(peer.id,marker);
   }else{
    marker.setLatLng([peer.point.latitude,peer.point.longitude]);
    marker.setOpacity(peer.stale?.5:1);
   }
  }
  if(!fitted.current){
   const pts:L.LatLngExpression[]=[];
   if(valid(point)) pts.push([point!.latitude,point!.longitude]);
   if(valid(destination)) pts.push([destination!.latitude,destination!.longitude]);
   if(valid(store)) pts.push([store!.latitude,store!.longitude]);
   if(pts.length>=2){
    instance.fitBounds(L.latLngBounds(pts),{padding:[36,36],maxZoom:16});
    fitted.current=true;
   }
  }
 },[mapKey,hasCenter,point?.latitude,point?.longitude,destination?.latitude,destination?.longitude,store?.latitude,store?.longitude,route,peers,live,courierPhoto]);
 if(!hasCenter)return <p role="status" className="text-xs text-slate-500 py-8 text-center">لا تتوفر إحداثيات للعرض بعد.</p>;
 return <div ref={container} role="img" aria-label="خريطة موقع المندوب والعميل" style={{height,width:'100%',borderRadius:12,overflow:'hidden',position:'relative',zIndex:0}}/>;
}
