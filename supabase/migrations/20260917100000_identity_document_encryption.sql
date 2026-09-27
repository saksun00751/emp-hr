-- Encrypts People.identity_document_ciphertext at rest (Thai ID / passport
-- numbers) using pgcrypto's symmetric PGP encryption, with the passphrase
-- stored in Supabase Vault rather than in application code or a migration
-- file -- nothing here or in the app ever holds the raw key.
--
-- `identity_document_hash` (added by the previous migration) is a
-- one-way SHA-256 digest of the plaintext, used only for the existing
-- `people_identity_document_hash_key` uniqueness index -- it can prove two
-- documents match without either being reversible from it.
--
-- All three helper functions are `security definer` (so they can read the
-- Vault secret, which ordinary roles cannot) but each re-checks the
-- `employees` permission-matrix grant itself before doing anything, the
-- same two-layer pattern the `people`/`employments` RLS policies already
-- use -- a caller can't turn "I can call this function" into "I can
-- encrypt/decrypt/hash for a resource I have no grant on."
create extension if not exists pgcrypto with schema extensions;

do $$
begin
  if not exists (
    select 1 from vault.secrets where name = 'identity_document_key'
  ) then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'identity_document_key',
      'Symmetric passphrase for pgp_sym_encrypt/decrypt on people.identity_document_ciphertext.'
    );
  end if;
end $$;

create or replace function public.has_employees_grant(required_action text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_owner() or exists (
    select 1 from public.permission_grants
    where admin_id = auth.uid()
      and resource = 'employees'
      and action = required_action
      and granted = true
  );
$$;

revoke all on function public.has_employees_grant(text) from public;
grant execute on function public.has_employees_grant(text) to authenticated;

create or replace function public.encrypt_identity_document(plain text)
returns text
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  passphrase text;
begin
  if not (public.has_employees_grant('create') or public.has_employees_grant('update')) then
    raise exception 'permission denied';
  end if;

  select decrypted_secret into passphrase
  from vault.decrypted_secrets
  where name = 'identity_document_key';

  if passphrase is null then
    raise exception 'identity_document_key is not configured';
  end if;

  return encode(pgp_sym_encrypt(plain, passphrase), 'base64');
end;
$$;

create or replace function public.decrypt_identity_document(cipher text)
returns text
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  passphrase text;
begin
  if not public.has_employees_grant('read') then
    raise exception 'permission denied';
  end if;

  select decrypted_secret into passphrase
  from vault.decrypted_secrets
  where name = 'identity_document_key';

  if passphrase is null then
    raise exception 'identity_document_key is not configured';
  end if;

  return pgp_sym_decrypt(decode(cipher, 'base64'), passphrase);
end;
$$;

create or replace function public.hash_identity_document(plain text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not (public.has_employees_grant('create') or public.has_employees_grant('update')) then
    raise exception 'permission denied';
  end if;

  return encode(extensions.digest(plain, 'sha256'), 'hex');
end;
$$;

revoke all on function public.encrypt_identity_document(text) from public;
revoke all on function public.decrypt_identity_document(text) from public;
revoke all on function public.hash_identity_document(text) from public;
grant execute on function public.encrypt_identity_document(text) to authenticated;
grant execute on function public.decrypt_identity_document(text) to authenticated;
grant execute on function public.hash_identity_document(text) to authenticated;
