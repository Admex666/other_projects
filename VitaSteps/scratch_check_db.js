const { createClient } = require('./landing_predikalo1/node_modules/@supabase/supabase-js');
const fs = require('fs');
const dotenv = require('./landing_predikalo1/node_modules/dotenv');

let envConfig = {};
try {
  const envContent = fs.readFileSync('landing_predikalo1/.env.local', 'utf8');
  envConfig = dotenv.parse(envContent);
} catch (e) {
  try {
    const envContent = fs.readFileSync('.env', 'utf8');
    envConfig = dotenv.parse(envContent);
  } catch (err) {}
}

const supabaseUrl = envConfig.NEXT_PUBLIC_SUPABASE_URL || 'https://jfttuhzojuhobgofkqqt.supabase.co';
const supabaseKey = envConfig.SUPABASE_SERVICE_ROLE_KEY || envConfig.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const supabase = createClient(supabaseUrl, supabaseKey);

async function check() {
  console.log('=== RECENT USERS ===');
  const { data: users } = await supabase.from('kitero_users').select('*').order('created_at', { ascending: false }).limit(5);
  console.log(users);

  console.log('=== RECENT ENTITLEMENTS ===');
  const { data: ents } = await supabase.from('kitero_entitlements').select('*').order('created_at', { ascending: false }).limit(5);
  console.log(ents);

  console.log('=== RECENT EVENTS ===');
  const { data: events } = await supabase.from('kitero_events').select('*').order('created_at', { ascending: false }).limit(10);
  console.log(events);
}
check();
