begin;

-- Match a point to published parcel outlines under the caller's existing access rules.
create or replace function public.parcels_at_location(
  latitude double precision,
  longitude double precision
)
returns table (
  property_id uuid,
  title text,
  district text,
  mandal text,
  village text,
  survey_number text
)
language sql stable set search_path = public as $$
  select p.id, p.title, f.district, f.mandal, f.village, f.survey_number
  from public.parcel_findings f
  join public.properties p on p.id = f.property_id
  cross join lateral (
    select ('(' || string_agg(
      format('(%s,%s)', vertex->>1, vertex->>0), ',' order by seq
    ) || ')')::polygon as outline
    from jsonb_array_elements(f.boundary) with ordinality as corners(vertex, seq)
  ) mapped
  where latitude between -90 and 90 and longitude between -180 and 180
    and p.listing_status = 'approved'
    and f.category = 'boundary' and f.boundary is not null and f.outcome <> 'unavailable'
    and (p.district, p.mandal, p.village, p.survey_number) =
      (f.district, f.mandal, f.village, f.survey_number)
    and point(longitude, latitude) <@ mapped.outline
  order by f.district, f.mandal, f.village, f.survey_number, p.id
$$;

revoke execute on function public.parcels_at_location(double precision, double precision) from public;
grant execute on function public.parcels_at_location(double precision, double precision) to anon, authenticated;

commit;
