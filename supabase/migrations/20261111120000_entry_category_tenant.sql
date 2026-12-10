-- 条目分类只能引用同一用户的分类，防止跨租户引用。

update public.entries e
set category_id = null,
    classification_status = 'uncategorized',
    classification_confidence = null,
    updated_at = now()
where e.category_id is not null
  and not exists (
    select 1
    from public.categories c
    where c.id = e.category_id
      and c.user_id = e.user_id
  );

update public.entries e
set suggested_category_id = null,
    updated_at = now()
where e.suggested_category_id is not null
  and not exists (
    select 1
    from public.categories c
    where c.id = e.suggested_category_id
      and c.user_id = e.user_id
  );

create or replace function private.enforce_entry_category_same_user()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.category_id is not null and not exists (
    select 1
    from public.categories c
    where c.id = new.category_id
      and c.user_id = new.user_id
  ) then
    raise exception 'entry category must belong to the same user'
      using errcode = '23503';
  end if;

  if new.suggested_category_id is not null and not exists (
    select 1
    from public.categories c
    where c.id = new.suggested_category_id
      and c.user_id = new.user_id
  ) then
    raise exception 'suggested category must belong to the same user'
      using errcode = '23503';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_entry_category_same_user() from public;

drop trigger if exists entries_category_same_user on public.entries;
create trigger entries_category_same_user
  before insert or update of category_id, suggested_category_id, user_id
  on public.entries
  for each row execute function private.enforce_entry_category_same_user();
