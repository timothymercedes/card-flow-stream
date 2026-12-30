/** Pure department classifier for PB Bazaar products (browser-safe, no secrets, no client). */

export const BAZAAR_DEPARTMENTS = [
  "Fashion", "Footwear", "Electronics", "Home", "Beauty", "Tools", "Automotive", "Sports & Outdoors", "Toys & Hobbies", "Collectibles",
] as const;

export type BazaarDepartment = (typeof BAZAAR_DEPARTMENTS)[number];

const isDepartment = (v: string): v is BazaarDepartment => (BAZAAR_DEPARTMENTS as readonly string[]).includes(v);

/**
 * Most specific first: footwear, vehicle parts, gaming electronics and collectibles beat
 * generic apparel words ("cap", "glove"); broad home/toy words only apply once the specific categories have had their turn.
 */
const RULES: [RegExp, BazaarDepartment][] = [
  // Unmistakable collectibles win even when the title also names a car, a ball or a shoe ("diecast model car").
  [/\b(die[- ]?cast|diecast|trading card|trading cards|sports card|sports cards|memorabilia|autographed|movie poster|movie posters|vintage poster|vintage posters)\b/i, "Collectibles"],
  // Room decoration and bedding are Home whatever pattern or picture they carry.
  [/\b(wallpaper|wall sticker|wall stickers|tapestry|bedspread|coverlet|quilt|wall art|wall picture|poster|posters|oil painting|digital painting)\b/i, "Home"],
  [/\b(shoe|shoes|sneaker|sneakers|boot|boots|heel|heels|sandal|sandals|slipper|slippers|loafer|loafers|flats|flip[- ]?flop|insole|cleat|cleats|oxford|espadrille)\b/i, "Footwear"],
  [/\b(vehicle accessory|vehicle accessories|automotive part|automotive parts|car accessory|car accessories|valve stem cap|valve stem caps|model s|model x|headlights|taillights|tesla|car|cars|truck|trucks|vehicle|vehicles|motorcycle|motorcycles|scooter|scooters|automotive|auto|tire|tires|tyre|tyres|wheel|wheels|rim|rims|brake|brakes|engine|oil filter|air filter|oxygen sensor|spark plug|valve cap|valve caps|glove box|floor mat|floor mats|windshield|bumper|exhaust|mud flap|roof rack|bike rack|jump starter|battery charger|car mount|phone mount|seat cover|seat covers|trunk organizer|obd2|dashboard|headlight|taillight|wiper|wipers|hubcap|hubcaps|wheel cover|wheel covers|spoiler|armrest|emblem|badge|body kit|fender|steering wheel|dashboard|console|cargo cover|truck bed|tail light|tail lights|fog light|model 3|model y|model 3\/y|cybertruck|juniper|highland|key card case|door panel|display cover|logo overlay|interior mod|exterior mod)\b/i, "Automotive"],
  [/\b(dual[- ]?sense|xbox|playstation|ps[345]|vr|meta quest|radios|gamecube|nintendo|switch pro|potentiometer|potentiometers|stickbox|motherboard|trigger board|contact pads|electronic|electronics|earbud|earbuds|earphone|earphones|headphone|headphones|earpiece|speaker|bluetooth|wireless|charger|charging|charging|cable|adapter|adaptor|power[- ]?bank|battery pack|usb|hdmi|router|modem|mouse|keyboard|monitor|webcam|camera|drone|gaming|gamepad|controller|thumbstick|thumbsticks|joystick|console|laptop|tablet|phone|smartphone|smartwatch|fitness[- ]?tracker|speaker|projector|microphone|led|neon|lamp strip|tv|screen|protector|phone stand|laptop stand|monitor stand|dock|hub|ssd|hard drive|fan|flashlight|torch|radio|headset|walkie[- ]?talkie)\b/i, "Electronics"],
  // Collectibles means things people collect. Words that only describe decoration or a pattern ("floral print",
  // "wall sticker", "tapestry", "wallpaper", "keychain", "binder") are not evidence and are left to the rules below,
  // because they filed bedspreads, dresses and wallpaper under Collectibles.
  [/\b(pok[eé]mon|tcg|card accessory|card accessories|card sleeve|card sleeves|toploader|toploaders|top loader|top loaders|deck box|deck boxes|card binder|card binders|vinyl record|vinyl records|comic|comics|manga|trading card|trading cards|sports card|sports cards|collectible|collectibles|collector'?s edition|memorabilia|autograph|autographed|enamel pin|lapel pin|funko|die[- ]?cast|diecast|commemorative coin|commemorative coins|collector coin|collector coins|stamp collection)\b/i, "Collectibles"],
  [/\b(jersey|jerseys|sweatshirt|sweatshirts|crewneck|underwear|lingerie|bra|bras|panties|thong|boxer|boxers|brief|briefs|sock|socks|stocking|stockings|tights|legging|leggings|shirt|shirts|blouse|tee|tees|t[- ]?shirt|t[- ]?shirts|dress|dresses|skirt|skirts|pants|jean|jeans|trouser|trousers|shorts|hoodie|hoodies|sweater|sweaters|cardigan|jacket|jackets|windbreaker|windbreakers|coat|coats|vest|pullover|parka|fleece|pajama|pajamas|sleepwear|robe|robes|swimwear|bikini|boardshorts|jumpsuit|romper|overall|overalls|suit|suits|tracksuit|jogger|joggers|sweatpant|sweatpants|cover[- ]?up|apron|glove|gloves|mitten|mittens|scarf|shawl|beanie|hat|cap|caps|belt|belts|wallet|wallets|purse|purses|handbag|handbags|tote|backpack|jewelry|jewellery|necklace|necklaces|bracelet|bracelets|earring|earrings|pendant|brooch|ring|rings|watch|watches|sunglass|sunglasses|apparel|clothing|garment|activewear|loungewear|bathrobe|bathrobes|sleeve|sleeves|crop top|bodysuit|camisole|henley|tunic|blazer|poncho|two[- ]piece|top|tops|kimono|kimonos)\b/i, "Fashion"],
  [/\b(beauty|skincare|serum|moisturizer|moisturiser|lotion|face cream|eye cream|hand cream|body cream|sunscreen|spf|cleanser|toner|mask|peel|exfoliant|makeup|cosmetic|cosmetics|foundation|concealer|mascara|lipstick|lip gloss|blush|eyeshadow|eyeliner|perfume|cologne|fragrance|shampoo|conditioner|haircare|hair oil|beard|mustache|razor|shaver|trimmer|clipper|clippers|nail|nails|manicure|pedicure|polish|soap|body wash|bath bomb|deodorant|toothbrush|floss|cotton pad|squishy|massage gun)\b/i, "Beauty"],
  [/\b(tool|tools|drill|screwdriver|wrench|spanner|hammer|mallet|pliers|saw|chisel|file|rasp|clamp|vise|sander|grinder|bolt|bolts|nut|nuts|screw|screws|anchor|anchors|tape measure|level|ladder|trowel|putty|epoxy|welding|solder|multimeter|workbench|toolkit|socket set|bit set|polisher|buffer|wax|polish|detailing kit|rotary tool)\b/i, "Tools"],
  [/\b(sport|sports|outdoors|golf|fitness|gym|yoga|pilates|dumbbell|dumbbells|kettlebell|barbell|weight plate|resistance band|resistance bands|exercise|workout|training|running|jogging|hiking|camping|tent|sleeping bag|backpack|fishing|rod|reel|tackle|hunt|hunting|archery|bike|bicycle|cycling|helmet|skateboard|scooter board|roller skate|surf|surfboard|paddle|kayak|canoe|ball|basketball|soccer|football|volleyball|tennis|badminton|racket|racquet|ping[- ]?pong|billiard|darts|skate|ski|snowboard|pool|beach towel|sun shade|cooler|grill|bbq|hammock|survival|first aid|emergency kit|tactical|campfire|bonfire|smores|s.mores|marshmallow)\b/i, "Sports & Outdoors"],
  [/\b(home|household|kitchen|kitchenware|cookware|bakeware|utensil|utensils|spatula|whisk|tongs|peeler|grater|knife|knives|cutlery|flatware|dish|dishes|plate|plates|bowl|bowls|mug|mugs|tumbler|tumblers|cup|cups|glass|glasses|bottle|bottles|thermos|pitcher|tray|placemat|napkin|appliance|blender|mixer|toaster|kettle|air fryer|rice cooker|espresso|coffee maker|bedding|bed sheet|sheets|duvet|comforter|quilt|pillow|pillows|mattress|blanket|blankets|throw|rug|rugs|carpet|mat|curtain|curtains|drape|blinds|towel|towels|washcloth|lamp|lamps|light|lights|bulb|candle|candles|vase|picture frame|frames|mirror|clock|shelf|shelves|bookcase|rack|hanger|storage|organizer|organisation|organiser|container|bin|bins|basket|baskets|hook|hooks|cleaning|cleaner|mop|broom|sponge|brush|duster|trash can|laundry|pet|pets|dog|dogs|puppy|cat|cats|kitten|litter|leash|pet collar|dog collar|cat collar|bed for pets|cage|aquarium|plant|plants|planter|garden|outdoor decor|sofa|couch|chair|chairs|stool|table|desk|ottoman|footrest|fire pit|spoon|spoons|fork|forks|ladle|colander|strainer|mixing bowl|serveware|pillowcase|pillowcases|dispenser|olive oil|dish soap|detergent|spout|wallpaper|wall sticker|wall stickers|sticker|stickers|decal|decals|wall art|art print|art prints|canvas print|canvas prints|framed print|tapestry|bedspread|coverlet|keychain|keychains|binder|binders)\b/i, "Home"],
  [/\b(toy|toys|puzzle|puzzles|lego|block|blocks|doll|dolls|plush|stuffed animal|action figure|action figures|figurine|figurines|board game|card game|playset|playsets|craft kit|kids|child|children|baby|babies|infant|toddler|nursery|pacifier|rattle|teether|playpen|stroller|diaper|book|books|novel|paperback|hardcover|illustration)\b/i, "Toys & Hobbies"],
];

/** Best department for a product from its own words; null when nothing specific matches. */
export function guessBazaarDepartment(text: string | null | undefined): BazaarDepartment | null {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  for (const [re, dept] of RULES) if (re.test(t)) return dept;
  return null;
}

/** Prefer an already-set department; otherwise classify from the supplied words. */
export function resolveBazaarDepartment(
  current: string | null | undefined,
  words: (string | null | undefined)[],
): BazaarDepartment | null {
  const c = (current ?? "").trim();
  if (c && isDepartment(c)) return c;
  return guessBazaarDepartment(words.filter(Boolean).join(" "));
}
