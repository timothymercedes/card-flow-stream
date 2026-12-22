-- Fix fulfillment wording only; keep existing guards, permissions, settings and records.
create or replace function public.listing_reads_as_vehicle(_department text, _title text, _description text, _details jsonb)
returns boolean language plpgsql immutable set search_path = public as $fn$
declare
  d jsonb := case when jsonb_typeof(_details) = 'object' then _details else '{}'::jsonb end;
  auto boolean := coalesce(_department, '') = 'automotive';
  t text := lower(coalesce(_title, '') || ' ' || coalesce(_description, ''));
  title text := lower(coalesce(_title, ''));
  noun_text text;
  yr boolean; mk boolean; nn boolean; pt boolean;
begin
  -- Replica and part words are read in the title only, so a description cannot be used to disguise a vehicle.
  if auto and lower(btrim(coalesce(d->>'type', ''))) in ('cars & suvs','trucks','motorcycles','atvs & utvs','rvs & campers','commercial vehicles','trailers & other vehicles','vehicles') then return true; end if;
  if auto and (btrim(coalesce(d->>'mileage','')) <> '' or btrim(coalesce(d->>'odometer_status','')) <> '' or btrim(coalesce(d->>'vin','')) <> ''
     or btrim(coalesce(d->>'vin_masked','')) <> '' or btrim(coalesce(d->>'vehicle_type','')) <> '' or btrim(coalesce(d->>'title_status','')) <> ''
     or btrim(coalesce(d->>'transmission','')) <> '') then return true; end if;
  if title ~ $re$\y(hot wheels|matchbox|diecast|die-cast|die cast|toy|toys|model kit|scale model|1[:/][0-9]{2}|rc|remote control|lego|funko|poster|card|cards|sticker|stickers|decal|decals|manual|brochure|keychain|power wheels|ride on|ride-on|pedal car|book|magazine|video game|game|ps4|ps5|xbox|nintendo|shirt|hoodie|hat|sign|print|photo)\y$re$ then return false; end if;
  if t ~ $re$\yvin\y[^a-z0-9]{0,5}[a-hj-npr-z0-9]{11,17}\y$re$ then return true; end if;
  noun_text := regexp_replace(t, $re$\y(local|in[- ]person)\s+pickup\y(?!\s+truck\y)|\ypickup\y(?!\s+truck\y)(?=\s+(available|only|in|at|near|by appointment)\y)$re$, ' ', 'g');
  yr := t ~ $re$\y(19[0-9]{2}|20[0-3][0-9])\y$re$; mk := t ~ $re$\y(ford|chevrolet|chevy|gmc|dodge|ram|jeep|chrysler|cadillac|buick|lincoln|tesla|toyota|honda|nissan|mazda|subaru|mitsubishi|lexus|acura|infiniti|hyundai|kia|genesis|bmw|mercedes|audi|volkswagen|vw|porsche|volvo|jaguar|land rover|range rover|fiat|alfa romeo|ferrari|lamborghini|maserati|bentley|mclaren|harley|yamaha|kawasaki|suzuki|ducati|triumph|polaris|can-am|freightliner|peterbilt|kenworth|mack|winnebago|airstream|rivian|lucid|pontiac|saturn|oldsmobile|mercury|hummer|saab|scion|isuzu)\y$re$; nn := noun_text ~ $re$\y(sedan|coupe|convertible|hatchback|minivan|suv|pickup truck|pickup|motorcycle|motorbike|dirt bike|atv|utv|side by side|four wheeler|quad bike|rv|motorhome|camper van|travel trailer|fifth wheel|semi truck|box truck|dump truck|tow truck|cargo van|utility trailer|enclosed trailer|car hauler|golf cart)\y$re$; pt := title ~ $re$\y(part|parts|fits|fit|compatible|oem|aftermarket|set of|pair of|wheel|wheels|rim|rims|tire|tires|bumper|hood|fender|grille|door|engine|motor|transmission|headlight|headlights|taillight|taillights|light|lights|mirror|seat|seats|cover|covers|mat|mats|battery|exhaust|muffler|radiator|alternator|starter|brake|brakes|rotor|rotors|shock|shocks|strut|struts|filter|sensor|stereo|radio|speaker|speakers|charger|mount|holder|rack|hitch|helmet|jacket|gloves|stand|lift|jack|tool|tools|kit|wax|polish|cleaner|shell|cap|key|fob|emblem|badge|spoiler|tent|awning|tarp|ramp|ramps|winch|plow|trim|panel|console|dash|dashboard|steering wheel|axle|carburetor|turbo|intake|harness|module|pump|hose|belt|bulb|bulbs|wiper|wipers|antenna|camera|gps|dash cam|liner|tonneau|toolbox)\y$re$;
  if (mk or nn) and t ~ $re$\y((clean|clear|salvage|rebuilt|branded|lien free) title|title in hand|runs and drives|odometer reads|one owner|carfax)\y$re$ and not pt then return true; end if;
  if yr and (mk or nn) and t ~ $re$\y[0-9]{1,3}(,[0-9]{3}| ?k)? (original |actual |highway )?(miles|mi)\y$re$ and not pt then return true; end if;
  if yr and nn and not pt then return true; end if;
  if auto and yr and mk and not pt then return true; end if;
  return false;
end $fn$;
