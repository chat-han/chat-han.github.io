alter table public.rangers_ai_usage
  drop constraint if exists rangers_ai_usage_model_id_check;

alter table public.rangers_ai_usage
  add constraint rangers_ai_usage_model_id_check
  check (model_id in (
    'zero',
    'mini',
    'reason',
    'code',
    'vision',
    'rangers',
    'moiz',
    'zum',
    'nayah',
    'fasheer',
    'ranger'
  ));
