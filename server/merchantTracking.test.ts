import test from 'node:test';import assert from 'node:assert/strict';import {merchantTracking, merchantTrackingOverview} from './merchantTracking.ts';
function fixture(){
  const rows:any={
    'orders/order-1':{id:'order-1',status:'assigned',store_id:'store-1',storeIds:['store-1','store-2'],store_ids:['store-1','store-2'],courierId:'courier',courier_id:'courier',orderStatus:'with_courier',profileId:'private',coordinates:{latitude:1,longitude:2},items:['secret']},
    'staff/merchant':{role:'restaurant',storeId:'store-1'},
    'tracking/order-1':{coordinates:{latitude:30,longitude:31.7},latitude:30,longitude:31.7,is_online:true,active:true,updatedAt:{seconds:123,nanoseconds:456},updated_at:{seconds:123,nanoseconds:456},secret:'hidden'}
  };
  const reads:string[]=[];
  const mockSupabase:any={
    from:(table:string)=>({
      select:()=>({
        eq:(col:string,val:string)=>({
          maybeSingle:async()=>{
            if(table==='orders'){
              reads.push(`orders/${val}`);
              return{data:rows[`orders/${val}`]||null,error:null};
            }
            if(table==='courier_locations'){
              reads.push(`tracking/order-1`);
              const t=rows['tracking/order-1'];
              return{data:t?{latitude:t.latitude??t.coordinates?.latitude,longitude:t.longitude??t.coordinates?.longitude,is_online:t.is_online??t.active,updated_at:t.updated_at??t.updatedAt}:null,error:null};
            }
            return{data:null,error:null};
          }
        })
      })
    })
  };
  const context:any={
    actor:{uid:'merchant',auth_time:100},
    role:'restaurant',
    verified:true,
    staff:{storeId:'store-1'},
    supabaseClient:mockSupabase,
    db:{doc:(path:string)=>({path}),runTransaction:async(fn:any)=>fn({get:async(ref:any)=>{reads.push(ref.path);return{data:()=>rows[ref.path]}}})}
  };
  return{rows,reads,context};
}
test('merchant receives only assigned-order GPS projection, no destination/customer/other products',async()=>{const f=fixture();const result=await merchantTracking({orderId:'order-1'},f.context);assert.deepEqual(result,{orderStatus:'with_courier',tracking:{coordinates:{latitude:30,longitude:31.7},active:true,updatedAt:{seconds:123,nanoseconds:456},comingToStore:false}});});
test('other store, missing/unverified identity, revoked account and changed staff fail before reading GPS',async()=>{for(const change of ['other-store','unverified','disabled','locked','revoked','role','missing']){const f=fixture();if(change==='other-store'){f.rows['orders/order-1'].storeIds=['store-2'];f.rows['orders/order-1'].store_ids=['store-2'];f.rows['orders/order-1'].store_id='store-2';}if(change==='unverified')f.context.verified=false;if(change==='disabled'||change==='locked'||change==='revoked')f.context.verified=false;if(change==='role'){f.rows['staff/merchant'].role='courier';f.context.role='courier';}if(change==='missing')delete f.rows['orders/order-1'];await assert.rejects(()=>merchantTracking({orderId:'order-1'},f.context));assert(!f.reads.includes('tracking/order-1'),change);}});
test('terminal/unassigned orders never return tracking; invalid coordinates are discarded',async()=>{for(const status of ['received','delivered','cancelled']){const f=fixture();f.rows['orders/order-1'].orderStatus=status;f.rows['orders/order-1'].status=status;assert.equal((await merchantTracking({orderId:'order-1'},f.context)).tracking,null);assert(!f.reads.includes('tracking/order-1'));}const f=fixture();f.rows['tracking/order-1'].coordinates.latitude=200;f.rows['tracking/order-1'].latitude=200;assert.equal((await merchantTracking({orderId:'order-1'},f.context)).tracking,null);await assert.rejects(()=>merchantTracking({orderId:'../bad'},f.context));});

test('the cashier follows the courier who accepted on the way to the store, and an unassigned ready order shows nothing',async()=>{const f=fixture();f.rows['orders/order-1'].status='ready';const result:any=await merchantTracking({orderId:'order-1'},f.context);assert.equal(result.tracking.comingToStore,true);assert.deepEqual(result.tracking.coordinates,{latitude:30,longitude:31.7});const g=fixture();g.rows['orders/order-1'].status='ready';g.rows['orders/order-1'].courier_id=null;assert.equal((await merchantTracking({orderId:'order-1'},g.context)).tracking,null);assert(!g.reads.includes('tracking/order-1'));});

test('merchantTrackingOverview scopes couriers strictly to active store orders and active own couriers', async () => {
  const nowIso = new Date().toISOString();
  const mockSupabase: any = {
    from: (table: string) => {
      if (table === 'stores') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'store-1', name: 'متجر الاختبار', latitude: 30.0131, longitude: 31.7381 },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'orders') {
        return {
          select: () => ({
            in: async () => ({
              data: [
                { id: 'ord-1', order_number: 'SNG-1', status: 'with_courier', courier_id: 'c-assigned', store_id: 'store-1', store_ids: ['store-1'] },
                { id: 'ord-other', order_number: 'SNG-2', status: 'with_courier', courier_id: 'c-other-store', store_id: 'store-2', store_ids: ['store-2'] },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            in: async () => ({
              data: [
                { id: 'c-assigned', full_name: 'مندوب الطلب', phone: '0101', role: 'courier', store_id: null, courier_status: 'active', off_duty: false },
                { id: 'c-own-active', full_name: 'مندوب المتجر', phone: '0102', role: 'store_courier', store_id: 'store-1', courier_status: 'active', off_duty: false },
                { id: 'c-own-suspended', full_name: 'مندوب موقوف', phone: '0103', role: 'store_courier', store_id: 'store-1', courier_status: 'suspended', off_duty: false },
                { id: 'c-other-store', full_name: 'مندوب متجر آخر', phone: '0104', role: 'store_courier', store_id: 'store-2', courier_status: 'active', off_duty: false },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'courier_locations') {
        return {
          select: async () => ({
            data: [
              { courier_id: 'c-assigned', latitude: 30.015, longitude: 31.74, is_online: true, updated_at: nowIso },
            ],
            error: null,
          }),
        };
      }
      if (table === 'nearby_courier_availability') {
        return {
          select: () => ({
            gt: async () => ({ data: [], error: null }),
          }),
        };
      }
      if (table === 'courier_presence') {
        return {
          select: async () => ({
            data: [
              { courier_id: 'c-own-active', receiving: true, last_seen_at: nowIso, location_at: nowIso, latitude: 30.014, longitude: 31.739, location_status: 'ok' },
            ],
            error: null,
          }),
        };
      }
      if (table === 'notification_devices') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { user_id: 'c-assigned', enabled: true, muted: false },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'nearby_dispatch_requests') {
        return {
          select: () => ({
            limit: async () => ({
              data: [
                { courier_id: 'c-assigned', status: 'accepted', expires_at: nowIso, push_status: 'sent' },
              ],
              error: null,
            }),
          }),
        };
      }
      return { select: async () => ({ data: [], error: null }) };
    },
  };

  const context: any = {
    actor: { uid: 'merchant', auth_time: 100 },
    role: 'restaurant',
    verified: true,
    staff: { storeId: 'store-1', storeIds: ['store-1'] },
    supabaseClient: mockSupabase,
  };

  const result = await merchantTrackingOverview({ storeId: 'store-1' }, context);
  assert.equal(result.store?.id, 'store-1');
  assert.deepEqual(result.couriers.map((c) => c.id), ['c-assigned', 'c-own-active']);
  assert.equal(result.couriers[0].activeOrderNumber, 'SNG-1');
  assert.equal(typeof result.couriers[0].distanceToStoreMeters, 'number');
  assert.equal(result.couriers[0].pushReachability, 'ready');
  assert.equal(result.couriers[0].dispatchStats?.accepted, 1);
  assert.equal(result.couriers[1].pushReachability, 'no_device');

  await assert.rejects(() => merchantTrackingOverview({ storeId: 'store-2' }, context));
});
