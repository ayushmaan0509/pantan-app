-- ADR-0015 §1: a distributor's claim no longer needs an invoice. Attaching one stays possible,
-- and the admin panel shows it when there is one. The switch is Pantan's existing setting
-- (build spec §10.3), so turning the requirement back on is one update to app.settings.

update app.settings
   set value = 'false'
 where key = 'require_claim_invoice';
