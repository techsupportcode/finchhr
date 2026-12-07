-- Reference data from FinchTrack (2026-12-07): every building with its real pin,
-- clock-in radius and shift overrides, and a clean department list per company
-- (FinchTrack's 60 departments, with typos and duplicates merged). No personal data.
-- Safe to re-run: buildings upsert by code, departments skip existing names.

insert into public.buildings (code, name, address, latitude, longitude, geofence_radius_m, shift_start, grace_minutes) values
  ('AVH', 'Aviation House', '29 Toyin Street, Ikeja, Lagos', 6.596161, 3.352027, 150, null, null),
  ('LAA', 'Lagos Aviation Academy', '4 Emina Crescent, Ikeja, Lagos', 6.596904, 3.35166, 150, null, null),
  ('SAK', 'Saka Tinubu', '40 Saka Tinubu, Victoria Island, Lagos', 6.42697, 3.421139, 150, null, null),
  ('ADM', 'Finchglow Travels Ademola', '25 Ademola, off Awolowo Road, Ikoyi, Lagos', 6.442024, 3.414044, 150, null, null),
  ('APP', 'Finchglow Travels Apapa', '7 Kofo Abayomi Crescent, Apapa, Lagos', 6.4466452, 3.3705048, 150, null, null),
  ('LGI', 'Finchglow Travels Lagos Island', '2/4 Davies Street, Lagos Island, Lagos', 6.454861, 3.384806, 150, null, null),
  ('FMH', 'Freeman House', '7th Floor, Marina Wing, Freeman House, Marina, Lagos', 6.449542, 3.393147, 150, null, null),
  ('GAT', 'GAT Local Wing', 'General Aviation Terminal, MMA, Ikeja, Lagos', 6.58444, 3.333215, 300, '07:00', 15),
  ('MM2', 'MM2 Domestic Terminal', 'MMA2 Domestic Terminal, Ikeja, Lagos', 6.5568, 3.3335, 300, '07:00', 15),
  ('MIA', 'MMIA International Terminal', 'Murtala Muhammed International Airport, Ikeja, Lagos', 6.576848, 3.322719, 300, '08:00', 15),
  ('SAH', 'SAHCO Cargo Complex', 'SAHCO Cargo Complex, Ikeja, Lagos', 6.5638, 3.31967, 150, null, null),
  ('SHL', 'Shell Implant (client site)', 'Marina, Eko Atlantic City, Victoria Island, Lagos', 6.40699, 3.40346, 150, '07:00', 15),
  ('AB1', 'Finchglow Travels Abuja 1', 'Yasuha Plaza, Adetokunbo Ademola Crescent, Wuse 2, Abuja', 9.073738, 7.476731, 150, null, null),
  ('AB2', 'Finchglow Travels Abuja 2', '29a Shakir Plaza, Michika Street, Area 11, Garki, Abuja', 9.0358655, 7.4997206, 150, null, null),
  ('ABJ', 'Abuja Airport Office', 'General Aviation Terminal, Nnamdi Azikiwe International Airport, Abuja', 9.0046, 7.270263, 310, null, null),
  ('ABI', 'Abuja Implant Office', 'Plot 461 Constitution Avenue, Central Business District, Abuja', 9.0488, 7.4795, 150, null, null),
  ('PHT', 'Finchglow Travels Port Harcourt', 'Cecilia Woke Plaza, 8 Sani Abacha Road, GRA Phase 3, Port Harcourt', 4.829411, 7.019814, 150, null, null),
  ('PHA', 'Port Harcourt Airport Office', 'By FAAN Admin Block, Port Harcourt International Airport, Omagwa', 5.007156, 6.949947, 150, null, null),
  ('PHI', 'Port Harcourt Implant Office', 'M3 Building, Room 5, Shell IA, Rumubiakani, Port Harcourt', 4.8282, 7.0329, 170, null, null),
  ('KAN', 'Finchglow Travels Kano', '8A JBS Plaza, 375 Civic Center Road, Kano', 12.003685, 8.540261, 150, null, null),
  ('WRI', 'Warri Osubi Airport', 'Osubi Airport, Warri', 5.594417, 5.818591, 220, null, null)
on conflict (code) do update set
  name = excluded.name, address = excluded.address, latitude = excluded.latitude, longitude = excluded.longitude,
  geofence_radius_m = excluded.geofence_radius_m, shift_start = excluded.shift_start, grace_minutes = excluded.grace_minutes,
  active = true;

insert into public.departments (company_id, name)
select c.id, d.name
from (values
  ('FCM', 'Accommodation'), ('FCM', 'Finance'), ('FCM', 'Implant'), ('FCM', 'M&E'), ('FCM', 'Meet and Greet'),
  ('FCM', 'Operations'), ('FCM', 'Protocol'), ('FCM', 'Sales'), ('FCM', 'Strategy'), ('FCM', 'Travel'),
  ('FCM', 'Visa and Immigration'),
  ('FGB', 'Admin'),
  ('FGH', 'BMC'), ('FGH', 'DCPO'), ('FGH', 'Finance'), ('FGH', 'OOGMD'), ('FGH', 'People and Culture'),
  ('FGH', 'RAC'), ('FGH', 'Tech'),
  ('FGT', 'Accounts'), ('FGT', 'Destination'), ('FGT', 'Finance'), ('FGT', 'Operations'), ('FGT', 'Sales'), ('FGT', 'Strategy'),
  ('FHL', 'Customer Success'), ('FHL', 'Destination'), ('FHL', 'Finance'), ('FHL', 'Marketing'), ('FHL', 'Operations'),
  ('LAA', 'Admin'), ('LAA', 'Finance'), ('LAA', 'Operations'), ('LAA', 'Sales'), ('LAA', 'Training'),
  ('TVD', 'Finance'), ('TVD', 'Operations'), ('TVD', 'Sales')
) as d(company, name)
join public.companies c on c.code = d.company
where not exists (select 1 from public.departments x where x.company_id = c.id and lower(x.name) = lower(d.name));
