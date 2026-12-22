import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ProvisionDriverBody {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!authHeader || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Unauthorized or missing config' }), { status: 401 });
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const { data: role } = await userClient.rpc('get_my_role');
  if (role !== 'admin') {
    return new Response(JSON.stringify({ error: 'Forbidden: admin only' }), { status: 403 });
  }

  const body = (await req.json()) as ProvisionDriverBody;
  if (!body.email || !body.password || !body.fullName) {
    return new Response(JSON.stringify({ error: 'email, password, and fullName are required' }), { status: 400 });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
    email: body.email.trim(),
    password: body.password,
    email_confirm: true,
    user_metadata: { full_name: body.fullName.trim() },
  });

  if (createErr || !created.user) {
    return new Response(JSON.stringify({ error: createErr?.message ?? 'Failed to create driver' }), { status: 400 });
  }

  await adminClient
    .from('profiles')
    .update({
      role: 'driver',
      full_name: body.fullName.trim(),
      phone: body.phone?.trim() || null,
    })
    .eq('id', created.user.id);

  await adminClient.from('admin_audit_logs').insert({
    admin_id: user.id,
    action: 'PROVISION_DRIVER',
    target_type: 'profile',
    target_id: created.user.id,
    metadata: { email: body.email.trim() },
  });

  return new Response(
    JSON.stringify({ success: true, driver_id: created.user.id }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
