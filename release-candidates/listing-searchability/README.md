# Existing listing searchability (review candidate — NOT applied to the live database)

Read from the live database Dec 11 2026 (non-demo listings):
- 3 Marketplace listings store their category as the display name "Pokémon" instead of the key `pokemon`
  (Dragonite, Jolteon, Dark Dugtrio). The live search adds the words "Pokémon Pokemon" only for the key, which is why
  typing "pokemon" found nothing in the database search. The app now matches these by meaning, so they are found today;
  `correction.sql` makes the stored records right as well, so every reader agrees.
- 8 listings have no category at all (7 also have no department). They are closed or older records; their category
  cannot be known without the seller, so they are NOT changed. They are listed by `review.sql` for confirmation.
- No listing records a brand yet; new and edited general-merchandise listings now require one (or Unbranded / Unknown).

`correction.sql` changes only `category` (and `department` where empty) on rows whose category is exactly a known
display name. IDs, dates, photos, descriptions, prices, stock, views, likes, offers, bids, orders, ownership and
visibility are untouched. It is safe to run twice. Undo: `undo.sql` restores the previous text from the saved copy.
