-- Store the street-level address as separate fields. Existing free-form
-- address_detail values cannot be parsed safely, so preserve the original
-- text in address_house_number and retain address_detail as a legacy column.
alter table public.people
  add column address_house_number text,
  add column address_road text,
  add column address_soi text;

update public.people
set address_house_number = address_detail
where address_detail is not null
  and address_house_number is null;

comment on column public.people.address_house_number is
  'House or building number. Legacy address_detail text was copied here during migration.';
comment on column public.people.address_road is 'Road name.';
comment on column public.people.address_soi is 'Soi or alley name/number.';
comment on column public.people.address_detail is
  'Legacy combined street address retained for backward compatibility; new writes use the split columns.';
