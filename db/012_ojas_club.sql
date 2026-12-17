-- Ojas Hypothesis FC (manager Prachi). Players and ratings live in the game code, like every other club.
-- Only the SHA-256 of the club's access code is stored; the code itself is never in the repository.
insert into public.clubs(id, name, short, manager) values ('ojas','Ojas Hypothesis FC','OJS','Prachi')
on conflict (id) do update set name = excluded.name, short = excluded.short, manager = excluded.manager;
insert into public.club_claim_codes(club_id, code_hash) values ('ojas','726be437e722c11163143dbe5074533ab258310499ddc3deabefd2555f018a4b')
on conflict (club_id) do nothing;
