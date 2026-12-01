begin;

alter table public.enquiries
  add column if not exists visit_at timestamptz,
  add column if not exists visit_meeting_point text;
alter table public.enquiries drop constraint if exists enquiries_status_check;
alter table public.enquiries add constraint enquiries_status_check
  check (status in ('new','replied','visit_proposed','visit_scheduled','closed'));

create or replace function public.guard_enquiry() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.buyer_id := coalesce(auth.uid(), new.buyer_id);
    -- Serialize against a seller changing availability before the enquiry is saved.
    select seller_id into new.seller_id from public.properties
      where id = new.property_id and listing_status = 'approved' and availability <> 'sold'
      for share;
    if not found then raise exception 'This property is no longer accepting enquiries.'; end if;
    new.status := 'new';
    new.seller_reply := '';
    new.visit_at := null;
    new.visit_meeting_point := null;
    return new;
  end if;

  new.property_id := old.property_id;
  new.buyer_id := old.buyer_id;
  new.seller_id := old.seller_id;

  if auth.uid() = old.buyer_id and auth.uid() is distinct from old.seller_id then
    new.seller_reply := old.seller_reply;
    new.visit_at := old.visit_at;
    new.visit_meeting_point := old.visit_meeting_point;
    if old.status = 'visit_proposed' and new.status = 'visit_scheduled' then
      if old.visit_at is null or old.visit_at <= now() then
        raise exception 'This visit proposal has expired.';
      end if;
    else
      new.status := old.status;
    end if;
  else
    if not public.is_admin() and auth.uid() is not null then
      new.message := old.message;
      new.phone := old.phone;
      new.buyer_name := old.buyer_name;
      new.wants_site_visit := old.wants_site_visit;
      new.preferred_date := old.preferred_date;
    end if;
    if old.status = 'new' and new.status = 'new' and
      new.seller_reply is distinct from old.seller_reply and btrim(new.seller_reply) <> '' then
      new.status := 'replied';
    end if;
    if new.status = 'visit_scheduled' and
      (old.status <> 'visit_scheduled' or (new.visit_at, new.visit_meeting_point)
        is distinct from (old.visit_at, old.visit_meeting_point)) then
      raise exception 'Propose the new visit time for the buyer to accept.';
    end if;
    if new.status = 'visit_proposed' and (old.status <> 'visit_proposed' or
      (new.visit_at, new.visit_meeting_point) is distinct from (old.visit_at, old.visit_meeting_point)) then
      new.visit_meeting_point := btrim(new.visit_meeting_point);
      if not new.wants_site_visit or new.visit_at is null or new.visit_at <= now()
        or coalesce(char_length(new.visit_meeting_point), 0) not between 1 and 300 then
        raise exception 'A visit request, future time and meeting point are required.';
      end if;
    end if;
  end if;
  if new.status not in ('visit_proposed', 'visit_scheduled') then
    new.visit_at := null;
    new.visit_meeting_point := null;
  end if;
  return new;
end $$;

commit;
