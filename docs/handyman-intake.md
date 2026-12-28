# HANDYMAN: daily intake from WhatsApp (for Cal)

Managers post repair asks for Ruben in the WhatsApp chat "CH >> RUBEN COMMS".
Staff can also add items on wklyprgrss.com/handyman. Once a day Cal reads the
chat and adds any ask that is not on the list yet, so nothing posted only in
the chat gets lost.

## What counts as an item

- A new ask for handyman work: something broken, loose, missing or needing
  install or repair at a venue.
- Plumbing, electrical, refrigeration and cleaning are not handyman work. If
  one comes up, add it with `trade` set to that word so B sees it; it stays off
  Ruben's list.
- Not an item: "Copy", "Done", thanks, scheduling chatter, photos with no ask.
- Ruben replies "Done" to an ask that is on the list: leave it. Ruben or a CH
  leader marks it done in the app with a photo. Cal does not close items.

## One row per ask

Insert into `handyman_items`:

| column | value |
| --- | --- |
| `venue_id` | the venue's id from `venues` (match the code: LEIL, STOC, HOOD...) |
| `title` | the job, short, starting with the verb: "Repair back door". No commas, ever. No venue name; the list shows it |
| `detail` | anything else useful from the message, or null |
| `priority` | `urgent` (safety, leak, gas, locked out, can't serve), `high` (health inspection, pests, guest facing), `normal` (everything else), `low` (nice to have) |
| `due` | added date plus 1 / 3 / 7 / 14 days for urgent / high / normal / low |
| `requested_by` | the sender's first and last name |
| `created_at` | leave it out: it is the day the item came onto HANDYMAN, and the due date counts from it |
| `first_flagged` | the date of the message |
| `trade` | `handyman` unless it is plumbing, electrical, refrigeration or cleaning |
| `source` | `whatsapp` |
| `source_ref` | the WhatsApp message id (`wa_feed.msg_id`) |
| `photo_paths` | `{}`, or the storage paths of photos uploaded for it (below) |

Shared locations map to one venue: Neighborhood, Noble and Young Blood go under
HOOD with the name at the start of the title ("Noble: ..."). Seneca and TRC go
under STOC.

## Never twice

`source_ref` is unique per source, so a re-run cannot add the same message
twice:

```sql
insert into handyman_items
  (venue_id, title, detail, priority, due, requested_by, first_flagged, trade, source, source_ref, photo_paths)
values
  ('<venue id>', 'Remount bathroom mirror', null, 'normal', '2027-01-05',
   'Charlie Hopper', '2026-12-29', 'handyman', 'whatsapp', '<msg_id>', '{}')
on conflict (source, source_ref) where source_ref is not null do nothing;
```

Before inserting, also check the open list for the same venue for an item that
already covers it (staff may have added it in the app). If one does, skip it.

## Photos

Upload to the `photos` storage bucket at `handyman/ask/<item id>-<unix ms>.jpg`
and put that path in `photo_paths`. The item id must be chosen before the
upload, so generate the uuid first and insert with it.

## Report

After each run, one line back to B: how many added, by venue, and anything
that looked like an ask but could not be placed.
