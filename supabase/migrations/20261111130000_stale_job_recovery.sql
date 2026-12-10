-- 回收执行中断的 running 任务，避免函数崩溃或超时后任务永久卡住。

create index if not exists jobs_running_updated_idx
  on public.jobs (updated_at)
  where status = 'running';

create or replace function public.recover_stale_jobs(
  p_stale_after interval default interval '10 minutes'
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  recovered integer;
begin
  if p_stale_after is null or p_stale_after < interval '1 minute' then
    raise exception 'stale interval must be at least one minute'
      using errcode = '22023';
  end if;

  with stale as (
    select id, attempt_count, max_attempts
    from public.jobs
    where status = 'running'
      and updated_at < now() - p_stale_after
    for update skip locked
  )
  update public.jobs j
  set attempt_count = s.attempt_count + 1,
      status = case
        when s.attempt_count + 1 >= s.max_attempts then 'failed'
        else 'pending'
      end,
      last_error = '任务执行中断，已自动回收',
      next_run_at = case
        when s.attempt_count + 1 >= s.max_attempts then now()
        else now() + interval '30 seconds' * power(2, s.attempt_count + 1)
      end,
      updated_at = now()
  from stale s
  where j.id = s.id;

  get diagnostics recovered = row_count;
  return recovered;
end;
$$;

revoke all on function public.recover_stale_jobs(interval)
  from public, anon, authenticated;
grant execute on function public.recover_stale_jobs(interval) to service_role;
