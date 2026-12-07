/**
 * Reel categories. To add one, add a line here: the tabs, filters, interest picker and creator all read this list.
 * A reel joins a category through a hashtag in its caption, so one reel can sit in several categories
 * and nothing extra is stored about it.
 */
export type ReelCategory = { key: string; label: string; tags: readonly string[] };
export type ReelCategoryGroup = { key: string; label: string; sensitive?: boolean; categories: readonly ReelCategory[] };

export const REEL_CATEGORY_GROUPS: readonly ReelCategoryGroup[] = [
  { key: "politics-current-events", label: "Politics and Current Events", sensitive: true, categories: [
    { key: "politics", label: "Politics", tags: ["politics", "political"] },
    { key: "current-events", label: "Current Events", tags: ["currentevents"] },
    { key: "news", label: "News", tags: ["news", "breakingnews"] },
    { key: "world-affairs", label: "World Affairs", tags: ["worldaffairs", "world"] },
    { key: "social-issues", label: "Social Issues", tags: ["socialissues"] },
  ] },
  { key: "religion-spirituality", label: "Religion and Spirituality", sensitive: true, categories: [
    { key: "religion", label: "Religion", tags: ["religion", "faith"] },
    { key: "christianity", label: "Christianity", tags: ["christianity", "christian"] },
    { key: "islam", label: "Islam", tags: ["islam", "muslim"] },
    { key: "judaism", label: "Judaism", tags: ["judaism", "jewish"] },
    { key: "other-faiths", label: "Other Faiths", tags: ["otherfaiths", "hinduism", "buddhism", "sikhism"] },
    { key: "spirituality", label: "Spirituality", tags: ["spirituality", "spiritual"] },
    { key: "inspiration", label: "Inspiration", tags: ["inspiration", "inspirational"] },
  ] },
  { key: "entertainment-culture", label: "Entertainment and Culture", categories: [
    { key: "comedy", label: "Comedy", tags: ["comedy", "funny", "humor"] },
    { key: "music", label: "Music", tags: ["music"] },
    { key: "movies-tv", label: "Movies and Television", tags: ["movies", "tv", "film", "television"] },
    { key: "celebrity", label: "Celebrity", tags: ["celebrity", "celebs"] },
    { key: "gaming", label: "Gaming", tags: ["gaming", "games", "gamer"] },
    { key: "sports", label: "Sports", tags: ["sports", "sport"] },
    { key: "podcasts", label: "Podcasts", tags: ["podcasts", "podcast"] },
  ] },
  { key: "lifestyle", label: "Lifestyle", categories: [
    { key: "relationships", label: "Relationships", tags: ["relationships", "dating"] },
    { key: "food", label: "Food and Cooking", tags: ["food", "cooking", "recipe", "foodie"] },
    { key: "travel", label: "Travel", tags: ["travel"] },
    { key: "fitness", label: "Fitness", tags: ["fitness", "workout", "gym"] },
    { key: "beauty-fashion", label: "Beauty and Fashion", tags: ["beauty", "fashion", "style", "makeup"] },
    { key: "everyday-life", label: "Family and Everyday Life", tags: ["family", "everydaylife", "lifestyle"] },
    { key: "motivation", label: "Motivation", tags: ["motivation", "motivational"] },
  ] },
  { key: "education-knowledge", label: "Education and Knowledge", categories: [
    { key: "education", label: "Education", tags: ["education", "learn"] },
    { key: "science", label: "Science", tags: ["science"] },
    { key: "technology", label: "Technology", tags: ["technology", "tech"] },
    { key: "history", label: "History", tags: ["history"] },
    { key: "personal-development", label: "Personal Development", tags: ["personaldevelopment", "selfimprovement"] },
    { key: "how-to", label: "How-To and Tutorials", tags: ["howto", "tutorial", "tutorials", "diy"] },
  ] },
  { key: "business-finance", label: "Business and Finance", categories: [
    { key: "business", label: "Business", tags: ["business"] },
    { key: "entrepreneurship", label: "Entrepreneurship", tags: ["entrepreneurship", "entrepreneur", "startup"] },
    { key: "small-business", label: "Small Business", tags: ["smallbusiness"] },
    { key: "finance", label: "Finance", tags: ["finance", "investing"] },
    { key: "real-estate", label: "Real Estate", tags: ["realestate"] },
    { key: "marketing", label: "Marketing", tags: ["marketing"] },
  ] },
  { key: "collectibles-cards", label: "Collectibles and Trading Cards", categories: [
    { key: "pokemon", label: "Pokémon", tags: ["pokemon", "pokémon"] },
    { key: "sports-cards", label: "Sports Cards", tags: ["sportscards", "sportscard"] },
    { key: "yugioh", label: "Yu-Gi-Oh!", tags: ["yugioh"] },
    { key: "mtg", label: "Magic: The Gathering", tags: ["mtg", "magicthegathering"] },
    { key: "one-piece", label: "One Piece", tags: ["onepiece", "onepiecetcg"] },
    { key: "other-tcg", label: "Other Trading Card Games", tags: ["tcg", "lorcana", "digimon"] },
    { key: "unboxings", label: "Unboxings and Pulls", tags: ["unboxing", "pulls", "pull", "packopening"] },
    { key: "grading-collecting", label: "Grading and Collecting", tags: ["grading", "collecting", "collection", "collections", "collector"] },
    { key: "card-shows", label: "Card Shows", tags: ["cardshow", "cardshows"] },
    { key: "live-auctions", label: "Live Auctions", tags: ["liveauction", "auction", "auctions"] },
    { key: "seller-spotlights", label: "Seller Spotlights", tags: ["sellerspotlight"] },
    { key: "other-collectibles", label: "Other Collectibles", tags: ["collectibles", "comics", "coins", "toys"] },
  ] },
] as const;

/** Reels whose hashtags match no category are filed here. */
export const OTHER_CATEGORY: ReelCategory = { key: "other", label: "Other", tags: [] };
export const REEL_CATEGORY_LIST: readonly ReelCategory[] = REEL_CATEGORY_GROUPS.flatMap((g) => g.categories);
const BY_KEY = new Map<string, ReelCategory>([...REEL_CATEGORY_LIST, OTHER_CATEGORY].map((c) => [c.key, c]));
const GROUP_OF = new Map<string, ReelCategoryGroup>(REEL_CATEGORY_GROUPS.flatMap((g) => g.categories.map((c) => [c.key, g] as [string, ReelCategoryGroup])));
export const TAG_TO_CATEGORY = new Map<string, string>(REEL_CATEGORY_LIST.flatMap((c) => c.tags.map((t) => [t, c.key] as [string, string])));
export const reelCategory = (key: string) => BY_KEY.get(key);
export const reelCategoryLabel = (key: string) => BY_KEY.get(key)?.label ?? key;
/** Politics and religion choices get extra care: they are never shown to anyone else. */
export const isSensitiveCategory = (key: string) => GROUP_OF.get(key)?.sensitive === true;
/** The hashtag a creator's category choice adds to the caption. */
export const categoryHashtag = (key: string) => { const tag = BY_KEY.get(key)?.tags[0]; return tag ? `#${tag}` : null; };
