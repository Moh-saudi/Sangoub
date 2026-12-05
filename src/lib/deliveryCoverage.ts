import { supabase } from './supabase';
import { readServiceZonesConfig } from '../utils/serviceZones';

export async function loadDeliveryCoverage() {
  const { data, error } = await supabase.from('delivery_service_coverage')
    .select('config,updated_at').eq('id', true).single();
  const config = readServiceZonesConfig(data?.config);
  if (error || !config || typeof data?.updated_at !== 'string') {
    throw new Error('تعذر تحميل مناطق التغطية. حاول مجددًا.');
  }
  return { config, updatedAt: data.updated_at };
}
