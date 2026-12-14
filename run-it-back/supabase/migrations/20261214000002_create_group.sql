-- Create a group and return it in one call.
--
-- A plain insert can't return the new row: the "members see their groups"
-- policy is checked before the trigger has made the creator a member.
create or replace function public.create_group(p_name text)
returns public.groups
language plpgsql security definer
set search_path = ''
as $$
declare
  v_group public.groups;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  insert into public.groups (name, created_by)
  values (p_name, auth.uid())
  returning * into v_group;

  return v_group;
end;
$$;

revoke all on function public.create_group(text) from public, anon;
grant execute on function public.create_group(text) to authenticated;
