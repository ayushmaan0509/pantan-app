-- Accounts: session, sign-up, distributor lookup and approval, profile (build spec §10.4,
-- ADR-0009 §5–7). Port of the matching MockApi methods.
--
-- Every app.op_* function has the signature (p_user app.profiles, p_args jsonb) → jsonb and is
-- reachable only through public.api, which has already checked access and usage limits.
-- p_user is the caller's profile, or a row of nulls when there is none.
--
-- Sign-up runs in two halves (ADR-0009 §5). Supabase Auth verifies the email (or, later, the
-- mobile) with a one-time code and gives the app a session for a new auth user. One of the
-- register ops below then creates that user's profile. Passwords live in Supabase Auth only.

-- ================================================================ validation (rules.ts)

create function app.normalise_mobile(p_raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  d text := regexp_replace(coalesce(p_raw, ''), '\D', '', 'g');
begin
  if length(d) = 12 and left(d, 2) = '91' then
    d := substr(d, 3);
  elsif length(d) = 11 and left(d, 1) = '0' then
    d := substr(d, 2);
  end if;
  return d;
end $$;

create function app.is_valid_email(p_email text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(trim(p_email), '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and length(trim(p_email)) <= 254
$$;

create function app.username_taken(p_username text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.profiles where username = lower(trim(p_username)))
$$;

create function app.email_taken(p_email text, p_except uuid default null) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.profiles
                 where lower(email) = lower(trim(p_email)) and uid is distinct from p_except)
$$;

create function app.arg_pincode(p_args jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := coalesce(trim(p_args ->> 'pincode'), '');
begin
  if v !~ '^\d{6}$' then
    perform app.fail('VALIDATION', 'Enter a valid 6-digit pincode.', '{"field":"pincode"}');
  end if;
  return v;
end $$;

create function app.arg_gstin(p_args jsonb, p_required boolean) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := nullif(upper(trim(p_args ->> 'gstin')), '');
begin
  if v is null and not p_required then
    return null;
  end if;
  if v is null or v !~ '^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    perform app.fail('VALIDATION', 'Enter a valid 15-character GSTIN.', '{"field":"gstin"}');
  end if;
  return v;
end $$;

create type app.signup as (
  name text, mobile text, username text, email text, mobile_verified_at timestamptz
);

-- The checks every register op shares (MockApi assertSignup), plus what Supabase Auth has
-- verified for this user. At least one of email and mobile must be verified.
create function app.assert_signup(p_args jsonb) returns app.signup
language plpgsql set search_path = '' as $$
declare
  v_auth record;
  s app.signup;
begin
  select u.email, u.email_confirmed_at, u.phone, u.phone_confirmed_at into v_auth
  from auth.users u where u.id = auth.uid();

  s.name := app.arg_text(p_args, 'name', 80, false);
  if s.name is null then
    perform app.fail('VALIDATION', 'Enter your name.', '{"field":"name"}');
  end if;
  s.mobile := app.normalise_mobile(p_args ->> 'mobile');
  if s.mobile !~ '^[6-9]\d{9}$' then
    perform app.fail('VALIDATION', 'Enter a valid 10-digit mobile number.', '{"field":"mobile"}');
  end if;
  s.username := lower(trim(coalesce(p_args ->> 'username', '')));
  if s.username !~ '^[a-z0-9._]{3,20}$' then
    perform app.fail('VALIDATION', 'Use 3–20 lower-case letters, numbers, dots or underscores.',
                     '{"field":"username"}');
  end if;
  if app.username_taken(s.username) then
    perform app.fail('USERNAME_TAKEN', 'This username is taken.');
  end if;
  if exists (select 1 from app.profiles p where p.mobile = s.mobile) then
    perform app.fail('MOBILE_TAKEN', 'This mobile number is already registered.');
  end if;

  -- The email is the one Supabase Auth verified, never one the client merely claims.
  s.email := case when v_auth.email_confirmed_at is not null then lower(v_auth.email) end;
  s.mobile_verified_at := case
    when v_auth.phone_confirmed_at is not null and v_auth.phone = '91' || s.mobile
    then app.clock() end;
  if s.email is null and s.mobile_verified_at is null then
    perform app.fail('VALIDATION', 'Verify your email first.', '{"field":"verificationToken"}');
  end if;
  if s.email is not null and app.email_taken(s.email) then
    perform app.fail('VALIDATION', 'This email is already registered.',
                     '{"field":"email","reason":"taken"}');
  end if;
  return s;
end $$;

-- Creates the profile and wallet. A unique-key race (two sign-ups for one username at once)
-- reads the same as the check that would have caught it.
create function app.create_profile(p app.profiles) returns app.profiles
language plpgsql set search_path = '' as $$
declare
  v_constraint text;
begin
  insert into app.profiles select (p).* returning * into p;
  insert into app.wallets (uid, updated_at) values (p.uid, p.created_at);
  return p;
exception when unique_violation then
  get stacked diagnostics v_constraint = constraint_name;
  case
    when v_constraint like '%username%' then
      perform app.fail('USERNAME_TAKEN', 'This username is taken.');
    when v_constraint like '%mobile%' then
      perform app.fail('MOBILE_TAKEN', 'This mobile number is already registered.');
    when v_constraint like '%email%' then
      perform app.fail('VALIDATION', 'This email is already registered.',
                       '{"field":"email","reason":"taken"}');
    else
      raise;
  end case;
end $$;

create function app.new_profile(p_role text, s app.signup) returns app.profiles
language plpgsql set search_path = '' as $$
declare
  p app.profiles;
begin
  p.uid := auth.uid();
  p.role := p_role;
  p.status := 'ACTIVE';
  p.name := s.name;
  p.username := s.username;
  p.email := s.email;
  p.mobile := s.mobile;
  p.mobile_verified_at := s.mobile_verified_at;
  p.language := 'en';
  p.city := '';
  p.state := '';
  p.pincode := '';
  p.created_at := app.clock();
  return p;
end $$;

-- ================================================================ ops: session and sign-up

-- getSession: the caller's session, or null when signed out, unregistered or not active.
create function app.op_get_session(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select case when p_user.status = 'ACTIVE' then app.session_json(p_user) else 'null'::jsonb end
$$;

create function app.op_is_username_available(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(not app.username_taken(coalesce(p_args ->> 'username', '')))
$$;

-- Runs before the app asks Supabase Auth to send a code (sendSignupOtp), so a taken mobile or
-- email is reported without spending an email or SMS.
create function app.op_check_signup(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_mobile text := app.normalise_mobile(p_args ->> 'mobile');
  v_email text := nullif(trim(p_args ->> 'email'), '');
begin
  if p_args ? 'mobile' then
    if v_mobile !~ '^[6-9]\d{9}$' then
      perform app.fail('VALIDATION', 'Enter a valid 10-digit mobile number.', '{"field":"mobile"}');
    end if;
    if exists (select 1 from app.profiles where mobile = v_mobile) then
      perform app.fail('MOBILE_TAKEN', 'This mobile number is already registered.');
    end if;
  end if;
  if v_email is not null then
    if not app.is_valid_email(v_email) then
      perform app.fail('VALIDATION', 'Enter a valid email.', '{"field":"email"}');
    end if;
    if app.email_taken(v_email) then
      perform app.fail('VALIDATION', 'This email is already registered.',
                       '{"field":"email","reason":"taken"}');
    end if;
  end if;
  return jsonb_build_object('resendInSec', 60);
end $$;

create function app.op_register_electrician(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.signup := app.assert_signup(p_args);
  p app.profiles := app.new_profile('ELECTRICIAN', s);
begin
  p.public_id := app.unique_id('PAN-1', 4, 'app.profiles', 'public_id');
  p.city := app.arg_text(p_args, 'city', 60);
  p.state := app.arg_text(p_args, 'state', 60);
  p.pincode := app.arg_pincode(p_args);
  p.language := coalesce(nullif(p_args ->> 'language', ''), 'en');
  if p.language not in ('en', 'bn', 'hi') then
    perform app.fail('VALIDATION', 'Choose a language.', '{"field":"language"}');
  end if;
  return app.session_json(app.create_profile(p));
end $$;

create function app.op_register_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.signup := app.assert_signup(p_args);
  p app.profiles := app.new_profile('DEALER', s);
  v_dist app.profiles;
begin
  p.business_name := app.arg_text(p_args, 'shopName', 100, false);
  if p.business_name is null then
    perform app.fail('VALIDATION', 'Enter your shop name.', '{"field":"shopName"}');
  end if;
  p.gstin := app.arg_gstin(p_args, false);
  select * into v_dist from app.profiles
  where public_id = app.normalise_code(p_args ->> 'distributorId');
  if v_dist.uid is null or v_dist.role <> 'DISTRIBUTOR' then
    perform app.fail('NOT_FOUND', 'No distributor found with this ID.');
  end if;
  if v_dist.status <> 'ACTIVE' then
    perform app.fail('NOT_ACTIVE', 'This distributor is not active yet.');
  end if;
  p.public_id := app.unique_id('DL-', 4, 'app.profiles', 'public_id');
  p.address := app.arg_text(p_args, 'address', 200);
  p.city := app.arg_text(p_args, 'city', 60);
  p.locality := p.city;
  p.state := app.arg_text(p_args, 'state', 60);
  p.pincode := app.arg_pincode(p_args);
  p.linked_distributor_uid := v_dist.uid;
  p.taking_redemptions := true;
  return app.session_json(app.create_profile(p));
end $$;

-- Distributors start PENDING_APPROVAL with an AP- application ID as their public ID; the
-- admin's approval issues the DS- ID (build spec §10.4).
create function app.op_register_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.signup := app.assert_signup(p_args);
  p app.profiles := app.new_profile('DISTRIBUTOR', s);
  v_areas text[];
begin
  p.business_name := app.arg_text(p_args, 'companyName', 100, false);
  if p.business_name is null then
    perform app.fail('VALIDATION', 'Enter your company name.', '{"field":"companyName"}');
  end if;
  p.gstin := app.arg_gstin(p_args, true);
  select coalesce(array_agg(trim(a)), '{}') into v_areas
  from jsonb_array_elements_text(
         case when jsonb_typeof(p_args -> 'serviceAreas') = 'array'
              then p_args -> 'serviceAreas' else '[]' end) a
  where trim(a) <> '';
  if cardinality(v_areas) = 0 then
    perform app.fail('VALIDATION', 'Add at least one district.', '{"field":"serviceAreas"}');
  end if;
  if cardinality(v_areas) > 20 or exists (select 1 from unnest(v_areas) a where length(a) > 40) then
    perform app.fail('VALIDATION', 'Too many districts.', '{"field":"serviceAreas"}');
  end if;
  p.status := 'PENDING_APPROVAL';
  p.application_id := app.unique_id('AP-', 5, 'app.distributor_applications', 'id');
  p.public_id := p.application_id;
  p.address := app.arg_text(p_args, 'address', 200);
  p.city := app.arg_text(p_args, 'city', 60);
  p.state := app.arg_text(p_args, 'state', 60);
  p.pincode := app.arg_pincode(p_args);
  p.service_areas := v_areas;
  p := app.create_profile(p);
  insert into app.distributor_applications (id, uid, status, submitted_at)
  values (p.application_id, p.uid, 'PENDING', p.created_at);
  return jsonb_build_object('applicationId', p.application_id);
end $$;

-- ================================================================ ops: distributors

create function app.op_lookup_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_id text := app.normalise_code(p_args ->> 'distributorId');
  v_app app.distributor_applications;
  v_dist app.profiles;
begin
  select * into v_app from app.distributor_applications where id = v_id;
  if v_app.id is not null then
    if v_app.status = 'APPROVED' and v_app.distributor_id is not null then
      select * into v_dist from app.profiles where public_id = v_app.distributor_id;
      if v_dist.status = 'ACTIVE' then
        return app.partner_summary(v_dist);
      end if;
    end if;
    perform app.fail('NOT_ACTIVE', 'This distributor is not active yet.');
  end if;
  select * into v_dist from app.profiles where public_id = v_id;
  if v_dist.uid is null or v_dist.role <> 'DISTRIBUTOR' then
    perform app.fail('NOT_FOUND', 'No distributor found with this ID.');
  end if;
  if v_dist.status <> 'ACTIVE' then
    perform app.fail('NOT_ACTIVE', 'This distributor is not active yet.');
  end if;
  return app.partner_summary(v_dist);
end $$;

create function app.application_status(p_application_id text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_app app.distributor_applications;
  p app.profiles;
begin
  select * into v_app from app.distributor_applications
  where id = upper(trim(coalesce(p_application_id, '')));
  if v_app.id is null then
    perform app.fail('NOT_FOUND', 'No application found with this ID.');
  end if;
  p := app.profile_by_uid(v_app.uid);
  return jsonb_strip_nulls(jsonb_build_object(
    'status', v_app.status, 'applicationId', v_app.id,
    'companyName', coalesce(p.business_name, p.name), 'ownerName', p.name,
    'serviceAreas', to_jsonb(coalesce(p.service_areas, '{}'::text[])),
    'distributorId', case when v_app.status = 'APPROVED' then v_app.distributor_id end,
    'issuedAt', case when v_app.status = 'APPROVED' then app.iso(p.issued_at) end));
end $$;

create function app.op_get_application_status(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.application_status(p_args ->> 'applicationId')
$$;

-- DistApproved "Go to Home": only the applicant's own signed-in session can do this.
create function app.op_activate_approved_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  st jsonb := app.application_status(p_args ->> 'applicationId');
begin
  if p_user.application_id is distinct from st ->> 'applicationId' then
    perform app.fail('NOT_FOUND', 'No application found with this ID.');
  end if;
  if st ->> 'status' = 'PENDING' then
    perform app.fail('PENDING_APPROVAL', 'Still under review.',
                     jsonb_build_object('applicationId', st ->> 'applicationId'));
  end if;
  if st ->> 'status' = 'REJECTED' then
    perform app.fail('NOT_ACTIVE', 'This application was not approved.');
  end if;
  return app.session_json(app.profile_by_uid(p_user.uid));
end $$;

-- Admin approval (build spec §10.4): issues the DS- ID and activates the account.
create function app.op_admin_approve_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_app app.distributor_applications;
  v_ds text;
  p app.profiles;
  v_now timestamptz := app.clock();
begin
  select * into v_app from app.distributor_applications
  where id = upper(trim(coalesce(p_args ->> 'applicationId', ''))) for update;
  if v_app.id is null then
    perform app.fail('NOT_FOUND', 'No application found with this ID.');
  end if;
  if v_app.status <> 'PENDING' then
    perform app.fail('INVALID_STATE', 'Application ' || v_app.id || ' is ' || v_app.status || '.',
                     jsonb_build_object('state', v_app.status));
  end if;
  v_ds := app.unique_id('DS-', 4, 'app.profiles', 'public_id');
  update app.distributor_applications
  set status = 'APPROVED', reviewed_at = v_now, reviewed_by = coalesce(auth.jwt() ->> 'email', 'admin'),
      distributor_id = v_ds
  where id = v_app.id;
  update app.profiles
  set status = 'ACTIVE', public_id = v_ds, issued_at = v_now, taking_redemptions = true
  where uid = v_app.uid
  returning * into p;
  perform app.notify(p.uid, 'DISTRIBUTOR_APPROVED', 'You''re approved',
    'Pantan has issued your Distributor ID ' || v_ds || '. Share it with your dealers.',
    v_now, 'green', 'shieldCheck', app.link('DistHome'));
  return app.application_status(v_app.id);
end $$;

create function app.op_admin_reject_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_app app.distributor_applications;
begin
  select * into v_app from app.distributor_applications
  where id = upper(trim(coalesce(p_args ->> 'applicationId', ''))) for update;
  if v_app.id is null then
    perform app.fail('NOT_FOUND', 'No application found with this ID.');
  end if;
  if v_app.status <> 'PENDING' then
    perform app.fail('INVALID_STATE', 'Application ' || v_app.id || ' is ' || v_app.status || '.',
                     jsonb_build_object('state', v_app.status));
  end if;
  update app.distributor_applications
  set status = 'REJECTED', reviewed_at = app.clock(),
      reviewed_by = coalesce(auth.jwt() ->> 'email', 'admin')
  where id = v_app.id;
  return app.application_status(v_app.id);
end $$;

-- ================================================================ ops: profile

create function app.op_get_me(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.profile_json(p_user)
$$;

-- updateProfile. Email isn't changed here: it's the login identifier, so the app changes it
-- through Supabase Auth, which verifies the new address, and app.sync_auth_email copies it.
create function app.op_update_profile(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  p app.profiles := p_user;
begin
  if p_args ? 'email' and lower(trim(coalesce(p_args ->> 'email', ''))) is distinct from lower(coalesce(p.email, '')) then
    perform app.fail('VALIDATION', 'Change your email from the verification screen.',
                     '{"field":"email","reason":"verify"}');
  end if;
  if p_args ? 'name' then
    p.name := app.arg_text(p_args, 'name', 80, false);
    if p.name is null then
      perform app.fail('VALIDATION', 'Enter your name.', '{"field":"name"}');
    end if;
  end if;
  if p_args ? 'pincode' then p.pincode := app.arg_pincode(p_args); end if;
  if p_args ? 'city' then p.city := coalesce(app.arg_text(p_args, 'city', 60, false), ''); end if;
  if p_args ? 'state' then p.state := coalesce(app.arg_text(p_args, 'state', 60, false), ''); end if;
  if p_args ? 'language' then
    p.language := p_args ->> 'language';
    if p.language is null or p.language not in ('en', 'bn', 'hi') then
      perform app.fail('VALIDATION', 'Choose a language.', '{"field":"language"}');
    end if;
  end if;
  if p_args ? 'photoUri' then
    -- A Storage path the app uploaded to: only the user's own avatars folder.
    p.photo_path := app.arg_text(p_args, 'photoUri', 300, false);
    if p.photo_path is not null and p.photo_path not like 'avatars/' || p.uid || '/%' then
      perform app.fail('VALIDATION', 'Upload the photo first.', '{"field":"photoUri"}');
    end if;
  end if;
  update app.profiles set
    name = p.name, pincode = p.pincode, city = p.city, state = p.state,
    language = p.language, photo_path = p.photo_path
  where uid = p.uid
  returning * into p;
  return app.profile_json(p);
end $$;
