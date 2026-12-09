-- 2026-12-09 운영 DB(jfooezuqzskkjyfbthej)에 v5.3 SQL을 적용하기 직전의 주문 검사 함수 (되돌리기용 기록)
-- 이 시점에는 public.kitc_features · public.kitc_round_progress 가 없었습니다.
CREATE OR REPLACE FUNCTION private.guard_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if TG_OP='UPDATE' and (new.room_id,new.player_id,new.round) is distinct from (old.room_id,old.player_id,old.round) then
 raise exception 'Submission identity cannot be changed'; end if;
 if not private.is_host(new.room_id) then
  if exists(select 1 from jsonb_each(new.alloc) e where e.key not in ('hwa','life','bank','car','pharm','steel','elec','net','tech','telecom') or e.value::text !~ '^[0-9]{1,9}$') then
   raise exception 'Invalid allocation'; end if;
 end if;
 return new;
end $function$;
