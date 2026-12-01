begin;

create table if not exists public.parcel_findings (
  property_id uuid not null references public.properties(id) on delete cascade,
  category text not null check (category in ('boundary','roads','adjoining','ownership','guideline_value','projects')),
  district text not null,
  mandal text not null,
  village text not null,
  survey_number text not null,
  outcome text not null check (outcome in ('documented','estimate','unavailable')),
  summary text not null check (char_length(btrim(summary)) between 1 and 1600),
  source text not null check (char_length(btrim(source)) between 1 and 200),
  checked_on date not null,
  boundary jsonb,
  primary key (property_id, category),
  check (boundary is null or (category = 'boundary' and outcome <> 'unavailable'))
);

create or replace function public.validate_parcel_finding() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  parcel public.properties%rowtype;
  vertex jsonb;
begin
  select * into parcel from public.properties where id = new.property_id for share;
  if not found or
    (parcel.district, parcel.mandal, parcel.village, parcel.survey_number)
    is distinct from (new.district, new.mandal, new.village, new.survey_number)
    or least(length(btrim(new.district)), length(btrim(new.mandal)),
      length(btrim(new.village)), length(btrim(new.survey_number))) = 0 then
    raise exception 'Refresh the listing and confirm the complete parcel reference before saving.';
  end if;
  if new.checked_on > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'The check date cannot be in the future.';
  end if;
  if new.boundary is not null then
    if jsonb_typeof(new.boundary) <> 'array' then
      raise exception 'The boundary must contain three to 100 coordinates.';
    end if;
    if jsonb_array_length(new.boundary) not between 3 and 100 then
      raise exception 'The boundary must contain three to 100 coordinates.';
    end if;
    for vertex in select value from jsonb_array_elements(new.boundary) loop
      if jsonb_typeof(vertex) <> 'array' then
        raise exception 'Enter valid latitude and longitude pairs.';
      end if;
      if jsonb_array_length(vertex) <> 2 or jsonb_typeof(vertex->0) <> 'number'
        or jsonb_typeof(vertex->1) <> 'number' then
        raise exception 'Enter valid latitude and longitude pairs.';
      end if;
      if abs((vertex->>0)::numeric) > 90 or abs((vertex->>1)::numeric) > 180 then
        raise exception 'Boundary coordinates are out of range.';
      end if;
    end loop;
    if (select count(distinct value) from jsonb_array_elements(new.boundary)) < 3 then
      raise exception 'Enter at least three different boundary points.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists validate_parcel_finding on public.parcel_findings;
create trigger validate_parcel_finding before insert or update on public.parcel_findings
  for each row execute function public.validate_parcel_finding();

alter table public.parcel_findings enable row level security;
grant select on public.parcel_findings to anon, authenticated;
grant insert, update, delete on public.parcel_findings to authenticated;

drop policy if exists "parcel findings visible" on public.parcel_findings;
create policy "parcel findings visible" on public.parcel_findings for select using (
  public.is_admin() or public.is_assigned(property_id) or exists (
    select 1 from public.properties p where p.id = property_id and p.listing_status = 'approved'
      and (p.district, p.mandal, p.village, p.survey_number) =
        (parcel_findings.district, parcel_findings.mandal, parcel_findings.village, parcel_findings.survey_number)
  )
);

drop policy if exists "parcel findings review" on public.parcel_findings;
create policy "parcel findings review" on public.parcel_findings for all to authenticated
  using (public.is_admin() or public.is_assigned(property_id))
  with check (public.is_admin() or public.is_assigned(property_id));

-- These are public marketplace listings. The function runs under the caller's RLS.
create or replace function public.nearby_parcel_listings(listing_id uuid)
returns table (id uuid, title text, price numeric, distance_km double precision)
language sql stable set search_path = public as $$
  with origin as (
    select lat::double precision as lat, lng::double precision as lng
    from public.properties where id = listing_id and listing_status = 'approved'
      and lat is not null and lng is not null
  ), distances as (
    select p.id, p.title, p.price::numeric, 6371 * acos(least(1.0, greatest(-1.0,
      sin(radians(o.lat)) * sin(radians(p.lat::double precision)) +
      cos(radians(o.lat)) * cos(radians(p.lat::double precision)) *
      cos(radians(p.lng::double precision - o.lng))
    ))) as distance_km
    from origin o cross join public.properties p
    where p.id <> listing_id and p.listing_status = 'approved' and p.availability <> 'sold'
      and p.lat between o.lat - 0.1 and o.lat + 0.1
      and p.lng between o.lng - 0.12 and o.lng + 0.12
  )
  select d.id, d.title, d.price, d.distance_km from distances d
  where d.distance_km <= 10 order by d.distance_km, d.id limit 5
$$;

revoke execute on function public.nearby_parcel_listings(uuid) from public;
grant execute on function public.nearby_parcel_listings(uuid) to anon, authenticated;

commit;
